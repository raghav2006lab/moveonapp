import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, MessageEvent, NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { Observable } from 'rxjs';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { requireUuid } from '../../common/uuid';
import { REALTIME_BUS, RealtimeBus } from '../realtime/realtime.bus';
import { toSse } from '../realtime/sse';
import { ROUTING_PROVIDER, RoutingProvider } from './routing.provider';
import {
  CLOCK_SKEW_FUTURE_S, CLOCK_SKEW_PAST_S, LOCATION_RETENTION_DAYS, LatLng, MAX_SPEED_KMH, PING_MIN_INTERVAL_MS, STALE_AFTER_SECONDS,
  START_WINDOW_AFTER_HOURS, START_WINDOW_BEFORE_MIN, haversineKm, validLatLng,
} from './tracking.rules';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

interface Plan { distanceMeters: number; durationSeconds: number; route: LatLng[]; source: string }

/**
 * Privacy model:
 *  - Only the listing's owner (publisher / bus operator owner) can start, ping and end a session.
 *  - A passenger can read it only with a CONFIRMED + paid booking on that listing, and only while the session is active.
 *  - Passengers get the LATEST point only (no history). History is kept briefly for dispute investigation and purged.
 *  - Public trip-share links show the vehicle position only while the session is active and the sharer's booking is live.
 *  - A user block does NOT switch tracking off: blocking must never reduce safety during a paid trip.
 */
@Injectable()
export class TrackingService {
  private cache = new Map<string, { exp: number; v: Plan }>();

  constructor(
    @Inject(PG_POOL) private pool: Pool,
    @Inject(REALTIME_BUS) private bus: RealtimeBus,
    @Inject(ROUTING_PROVIDER) private routing: RoutingProvider,
  ) {}

  // ---------------------------------------------------------------- driver side

  async mine(userId: string) {
    const result = await this.pool.query(
      `SELECT l.id,l.origin_name AS origin,l.dest_name AS destination,l.departs_at AS "departsAt",
       coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',coalesce(u.full_name,'Passenger'),
       'pickup',coalesce(ps.name,l.origin_name),'drop',coalesce(ds.name,l.dest_name),'seats',b.seats_count,'boarded',b.pickup_verified_at IS NOT NULL) ORDER BY b.id)
       FILTER (WHERE b.id IS NOT NULL),'[]'::jsonb) AS passengers
       FROM listings l LEFT JOIN bus_operators bo ON bo.id=l.operator_id
       LEFT JOIN bookings b ON b.listing_id=l.id AND b.booking_status='CONFIRMED' AND b.payment_status IN ('SUCCESS','PENDING')
       LEFT JOIN listing_stops ps ON ps.id=b.boarding_stop LEFT JOIN listing_stops ds ON ds.id=b.alighting_stop
       LEFT JOIN users u ON u.id=b.passenger_id
       WHERE coalesce(l.publisher_id,bo.owner_user_id)=$1 AND l.trip_status NOT IN ('COMPLETED','CANCELLED')
       AND (l.departs_at >= now()-interval '12 hours' OR b.dropped_at IS NOT NULL)
       GROUP BY l.id ORDER BY l.departs_at LIMIT 50`, [userId]);
    return result.rows;
  }

  async start(userId: string, listingId: string) {
    requireUuid(listingId, 'Trip');
    return withTransaction(this.pool, async (c) => {
      const q = await c.query(
        `SELECT l.id, l.trip_status, l.departs_at, COALESCE(l.publisher_id, bo.owner_user_id) AS owner_id,
                (l.departs_at - interval '${START_WINDOW_BEFORE_MIN} minutes' <= now()
                 AND l.departs_at + interval '${START_WINDOW_AFTER_HOURS} hours' > now()) AS in_window,
                (SELECT count(*) FROM bookings b WHERE b.listing_id=l.id AND b.booking_status='CONFIRMED' AND b.dropped_at IS NULL)::int AS passengers
           FROM listings l LEFT JOIN bus_operators bo ON bo.id=l.operator_id WHERE l.id=$1 FOR UPDATE OF l`, [listingId]);
      const l = q.rows[0];
      if (!l || l.owner_id !== userId) throw new NotFoundException('Trip not found');
      if (['COMPLETED', 'CANCELLED'].includes(l.trip_status)) throw new ConflictException('This trip is not active');
      if (!l.in_window) throw new ConflictException(`Live tracking can start ${START_WINDOW_BEFORE_MIN} minutes before departure`);
      if (l.passengers < 1) throw new ConflictException('No confirmed passengers on this trip');

      const cur = await c.query(`SELECT ended_at FROM tracking_sessions WHERE listing_id=$1 FOR UPDATE`, [listingId]);
      if (cur.rows[0] && !cur.rows[0].ended_at) return { active: true, alreadyActive: true, passengers: l.passengers };

      await c.query(
        `INSERT INTO tracking_sessions (listing_id, driver_id) VALUES ($1,$2)
         ON CONFLICT (listing_id) DO UPDATE SET ended_at=NULL, started_at=now(), last_lat=NULL, last_lng=NULL, last_speed_kmh=NULL, last_heading=NULL, last_ping_at=NULL`,
        [listingId, userId]);
      await c.query(
        `INSERT INTO notifications (user_id, kind, title, body)
         SELECT b.passenger_id,'TRACKING','Your ride is on the way','Live location is now available in your booking'
           FROM bookings b WHERE b.listing_id=$1 AND b.booking_status='CONFIRMED' AND b.payment_status IN ('SUCCESS','PENDING')`, [listingId]);
      return { active: true, alreadyActive: false, passengers: l.passengers };
    });
  }

  async ping(userId: string, listingId: string, b: any) {
    requireUuid(listingId, 'Trip');
    if (!validLatLng(b?.lat, b?.lng)) throw new BadRequestException('Valid lat and lng are required');
    const optNum = (v: unknown, min: number, max: number) => (v === undefined || v === null ? null : typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : NaN);
    const speed = optNum(b.speedKmh, 0, 300);
    const heading = optNum(b.heading, 0, 360);
    const accuracy = optNum(b.accuracyM, 0, 100000);
    if ([speed, heading, accuracy].some((x) => Number.isNaN(x))) throw new BadRequestException('Invalid speed, heading or accuracy');
    let recordedAt = new Date();
    if (b.recordedAt !== undefined) {
      const t = new Date(b.recordedAt);
      const skew = (Date.now() - +t) / 1000;
      if (isNaN(+t) || skew > CLOCK_SKEW_PAST_S || skew < -CLOCK_SKEW_FUTURE_S) throw new BadRequestException('Device clock is off or the location is too old');
      recordedAt = t;
    }
    const lat: number = b.lat; const lng: number = b.lng;

    const result = await withTransaction(this.pool, async (c) => {
      const q = await c.query(
        `SELECT last_lat, last_lng, EXTRACT(EPOCH FROM (now() - last_ping_at)) AS age_s
           FROM tracking_sessions WHERE listing_id=$1 AND driver_id=$2 AND ended_at IS NULL FOR UPDATE`, [listingId, userId]);
      const s = q.rows[0];
      if (!s) throw new ConflictException('Live tracking is not active for this trip');
      const age = s.age_s === null ? null : Number(s.age_s);
      if (age !== null && age * 1000 < PING_MIN_INTERVAL_MS) return { accepted: false as const, reason: 'too_frequent' };
      if (age !== null && age <= 600 && s.last_lat !== null) {
        const km = haversineKm({ lat: s.last_lat, lng: s.last_lng }, { lat, lng });
        const kmh = (km / Math.max(age, 1)) * 3600;
        if (km > 0.5 && kmh > MAX_SPEED_KMH) throw new HttpException('Location jump rejected', HttpStatus.UNPROCESSABLE_ENTITY);
      }
      await c.query(
        `INSERT INTO location_pings (listing_id, lat, lng, speed_kmh, heading, accuracy_m, recorded_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [listingId, lat, lng, speed, heading === null ? null : Math.round(heading) % 360, accuracy, recordedAt]);
      await c.query(
        `UPDATE tracking_sessions SET last_lat=$2, last_lng=$3, last_speed_kmh=$4, last_heading=$5, last_ping_at=now() WHERE listing_id=$1`,
        [listingId, lat, lng, speed, heading === null ? null : Math.round(heading) % 360]);
      return { accepted: true as const };
    });
    if (result.accepted) this.bus.publish(`track:${listingId}`, { lat, lng, speedKmh: speed, heading, at: recordedAt.toISOString() });
    return result;
  }

  async end(userId: string, listingId: string) {
    requireUuid(listingId, 'Trip');
    const r = await this.pool.query(`UPDATE tracking_sessions SET ended_at=now() WHERE listing_id=$1 AND driver_id=$2 AND ended_at IS NULL RETURNING listing_id`, [listingId, userId]);
    if (!r.rowCount) throw new NotFoundException('No active tracking session');
    this.bus.publish(`track:${listingId}`, { ended: true });
    return { active: false };
  }

  async ownerSnapshot(userId: string, listingId: string) {
    requireUuid(listingId, 'Trip');
    const q = await this.pool.query(
      `SELECT COALESCE(l.publisher_id, bo.owner_user_id) AS owner_id, s.ended_at, s.started_at, s.last_ping_at,
              (SELECT count(*) FROM bookings b WHERE b.listing_id=l.id AND b.booking_status='CONFIRMED' AND b.dropped_at IS NULL)::int AS passengers
         FROM listings l LEFT JOIN bus_operators bo ON bo.id=l.operator_id LEFT JOIN tracking_sessions s ON s.listing_id=l.id WHERE l.id=$1`, [listingId]);
    const r = q.rows[0];
    if (!r || r.owner_id !== userId) throw new NotFoundException('Trip not found');
    return { tracking: !r.started_at ? 'NOT_STARTED' : r.ended_at ? 'ENDED' : 'ACTIVE', lastPingAt: r.last_ping_at, passengers: r.passengers };
  }

  // ------------------------------------------------------------- passenger side

  private async passengerContext(userId: string, bookingId: string) {
    requireUuid(bookingId, 'Booking');
    const q = await this.pool.query(
      `SELECT b.dropped_at,b.passenger_id, b.booking_status, b.payment_status, b.pickup_verified_at,
              l.id AS listing_id, l.origin_name, l.origin_lat, l.origin_lng, l.dest_name, l.dest_lat, l.dest_lng
         FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE b.id=$1`, [bookingId]);
    const r = q.rows[0];
    if (!r || r.passenger_id !== userId || r.dropped_at || r.booking_status !== 'CONFIRMED') throw new NotFoundException('Booking not found');
    return r;
  }

  private async plan(key: string, from: LatLng, to: LatLng): Promise<Plan | null> {
    const hit = this.cache.get(key);
    if (hit && hit.exp > Date.now()) return hit.v;
    try {
      const [eta, route] = await Promise.all([this.routing.eta(from, to), this.routing.route(from, to)]);
      const v: Plan = { distanceMeters: eta.distanceMeters, durationSeconds: eta.durationSeconds, route, source: this.routing.name };
      if (this.cache.size > 500) this.cache.clear();
      this.cache.set(key, { exp: Date.now() + 20_000, v });
      return v;
    } catch {
      return null; // routing provider down: keep the live position, withhold ETA
    }
  }

  async passengerSnapshot(userId: string, bookingId: string) {
    const r = await this.passengerContext(userId, bookingId);
    const base = {
      bookingId, pickupVerified: !!r.pickup_verified_at,
      from: { name: r.origin_name, lat: r.origin_lat, lng: r.origin_lng },
      to: { name: r.dest_name, lat: r.dest_lat, lng: r.dest_lng },
    };
    const sq = await this.pool.query(
      `SELECT ended_at, last_lat, last_lng, last_speed_kmh, last_heading, last_ping_at,
              EXTRACT(EPOCH FROM (now() - last_ping_at))::int AS age_s, EXTRACT(EPOCH FROM last_ping_at)::bigint AS ping_epoch
         FROM tracking_sessions WHERE listing_id=$1`, [r.listing_id]);
    const s = sq.rows[0];
    if (!s) return { ...base, tracking: 'NOT_STARTED' as const };
    if (s.ended_at) return { ...base, tracking: 'ENDED' as const };
    if (s.last_lat === null) return { ...base, tracking: 'ACTIVE' as const, vehicle: null, waitingForFirstLocation: true };

    const stale = Number(s.age_s) > STALE_AFTER_SECONDS;
    const vehicle = { lat: s.last_lat, lng: s.last_lng, speedKmh: s.last_speed_kmh, heading: s.last_heading, updatedAt: s.last_ping_at, stale };
    const target = r.pickup_verified_at
      ? { kind: 'DESTINATION' as const, name: r.dest_name, lat: r.dest_lat, lng: r.dest_lng }
      : { kind: 'PICKUP' as const, name: r.origin_name, lat: r.origin_lat, lng: r.origin_lng };
    const plan = stale ? null : await this.plan(`${r.listing_id}:${target.kind}:${s.ping_epoch}`, vehicle, target);
    return {
      ...base, tracking: 'ACTIVE' as const, vehicle, target,
      eta: plan ? { seconds: plan.durationSeconds, distanceRemainingMeters: plan.distanceMeters, isEstimate: true, source: plan.source } : null,
      route: plan ? plan.route : null,
    };
  }

  async streamForBooking(userId: string, bookingId: string): Promise<Observable<MessageEvent>> {
    const r = await this.passengerContext(userId, bookingId);
    const q = await this.pool.query(`SELECT last_lat, last_lng, last_ping_at FROM tracking_sessions WHERE listing_id=$1 AND ended_at IS NULL`, [r.listing_id]);
    const s = q.rows[0];
    const initial = s?.last_lat != null ? { lat: s.last_lat, lng: s.last_lng, at: s.last_ping_at } : null;
    return toSse(this.bus.subscribe(`track:${r.listing_id}`), initial);
  }

  // ------------------------------------------------------------ public share link

  /** Unauthenticated view for someone a passenger shared their trip with. Minimal: position, route ends, ETA. */
  async publicLive(token: string) {
    const q = await this.pool.query(
      `SELECT b.dropped_at,b.booking_status, b.payment_status, b.pickup_verified_at, l.id AS listing_id,
              l.origin_name, l.dest_name, l.dest_lat, l.dest_lng
         FROM trip_shares s JOIN bookings b ON b.id=s.booking_id JOIN listings l ON l.id=b.listing_id
        WHERE s.token_hash=$1 AND s.expires_at > now()`, [sha(typeof token === 'string' ? token : '')]);
    const r = q.rows[0];
    if (!r) throw new NotFoundException('Link expired or invalid');
    const base = { from: r.origin_name, to: r.dest_name };
    if (r.dropped_at || r.booking_status !== 'CONFIRMED') return { ...base, tracking: 'ENDED' as const };
    const sq = await this.pool.query(
      `SELECT ended_at, last_lat, last_lng, last_ping_at, EXTRACT(EPOCH FROM (now() - last_ping_at))::int AS age_s,
              EXTRACT(EPOCH FROM last_ping_at)::bigint AS ping_epoch FROM tracking_sessions WHERE listing_id=$1`, [r.listing_id]);
    const s = sq.rows[0];
    if (!s) return { ...base, tracking: 'NOT_STARTED' as const };
    if (s.ended_at) return { ...base, tracking: 'ENDED' as const };
    if (s.last_lat === null) return { ...base, tracking: 'ACTIVE' as const, vehicle: null };
    const stale = Number(s.age_s) > STALE_AFTER_SECONDS;
    const vehicle = { lat: s.last_lat, lng: s.last_lng, updatedAt: s.last_ping_at, stale };
    const plan = stale ? null : await this.plan(`${r.listing_id}:DESTINATION:${s.ping_epoch}`, vehicle, { lat: r.dest_lat, lng: r.dest_lng });
    return { ...base, tracking: 'ACTIVE' as const, vehicle, etaSeconds: plan ? plan.durationSeconds : null, etaIsEstimate: true };
  }

  /** Stop sharing now: the link stops working immediately (it checks expires_at). */
  async revokeShares(userId: string, bookingId: string) {
    requireUuid(bookingId, 'Booking');
    const r = await this.pool.query(`UPDATE trip_shares SET expires_at=now() WHERE booking_id=$1 AND created_by=$2 AND expires_at > now()`, [bookingId, userId]);
    return { revoked: r.rowCount ?? 0 };
  }

  // ------------------------------------------------------------------ retention

  /** Daily job: delete old location history and close sessions nobody ended. */
  async purge(adminId: string) {
    return withTransaction(this.pool, async (c) => {
      const p = await c.query(`DELETE FROM location_pings WHERE created_at < now() - ($1 || ' days')::interval`, [String(LOCATION_RETENTION_DAYS)]);
      const s = await c.query(`UPDATE tracking_sessions SET ended_at=now() WHERE ended_at IS NULL AND COALESCE(last_ping_at, started_at) < now() - interval '6 hours'`);
      await c.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id, after) VALUES ($1,'LOCATION_PURGE','location_pings','batch',$2)`,
        [adminId, JSON.stringify({ pingsDeleted: p.rowCount, sessionsClosed: s.rowCount })]);
      return { pingsDeleted: p.rowCount ?? 0, sessionsClosed: s.rowCount ?? 0 };
    });
  }
}
