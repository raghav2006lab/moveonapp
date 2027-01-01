import {S3Storage} from '../verification/s3.provider';
import { sandbox, sandboxQR } from '../../sandbox';
import { normalizePhone } from '../auth/auth.service';
import { UnauthorizedException, BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';

export interface SearchParams {
  ac?: boolean;
  kind?: string;
  weekdays?: number[];
  listingId?: string;
  category?: string;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  radiusKm?: number;
  startMinute?: number;
  endMinute?: number;
  date?: string; // YYYY-MM-DD (IST)
  seats?: number;
  sort?: 'best' | 'price' | 'earliest' | 'rating' | 'detour';
  maxPrice?: number; // paise
  minRating?: number;
  verifiedOnly?: boolean;
  limit?: number;
}

const SORT_SQL: Record<string, string> = {
  best: '(pickup_km + drop_km) * 2 + EXTRACT(EPOCH FROM (departs_at - now())) / 3600.0 * 0.05 ASC',
  price: 'price_per_seat ASC, departs_at ASC',
  earliest: 'departs_at ASC',
  rating: 'rating DESC NULLS LAST, departs_at ASC',
  detour: '(pickup_km + drop_km) ASC, departs_at ASC',
};

@Injectable()
export class SearchService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  /**
   * Returns REAL inventory only (SCHEDULED, future, category enabled in city, not blocked).
   * Demo listings are flagged isDemo so the UI can label them.
   */
  explore(userId: string | null, q: Record<string, string>) {
    if (q.category && !['CAR_POOL', 'TAXI', 'BUS', 'BIKE_POOL', 'OFFICE_COMMUTE'].includes(q.category))
      throw new BadRequestException('Invalid ride category');
    return this.inventory(userId, {
      category: q.category,
      date: q.date,
      verifiedOnly: q.verifiedOnly === 'true',
      sort: q.sort === 'price' || q.sort === 'rating' ? q.sort : 'earliest',
      limit: 50,
    });
  }

  async watch(user: string, b: any) {
    const { from, to, seats, category, date } = b ?? {};
    for (const p of [from, to]) {
      if (
        typeof p?.name !== 'string' ||
        !p.name.trim() ||
        p.name.length > 240 ||
        !Number.isFinite(p.lat) ||
        Math.abs(p.lat) > 90 ||
        !Number.isFinite(p.lng) ||
        Math.abs(p.lng) > 180
      )
        throw new BadRequestException('Choose a pickup and destination');
    }
    if (
      !Number.isInteger(seats) ||
      seats < 1 ||
      seats > 6 ||
      (category != null && !['CAR_POOL', 'TAXI', 'BUS', 'BIKE_POOL', 'OFFICE_COMMUTE'].includes(category)) ||
      (date != null &&
        (typeof date !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0, 10) !== date ||
          date < '2020-01-01'))
    )
      throw new BadRequestException('Check date, category and seats');
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
      await db.query("DELETE FROM route_requests WHERE user_id=$1 AND created_at<now()-interval '7 days'", [
        user,
      ]);
      await db.query(
        `INSERT INTO route_requests(user_id,origin,destination,from_lat,from_lng,to_lat,to_lng,seats,category,travel_day)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        ON CONFLICT(user_id,from_lat,from_lng,to_lat,to_lng) DO UPDATE SET
        origin=$2,destination=$3,seats=$8,category=$9,travel_day=$10,created_at=now()`,
        [user, from.name, to.name, from.lat, from.lng, to.lat, to.lng, seats, category, date],
      );
      if ((await db.query('SELECT id FROM route_requests WHERE user_id=$1', [user])).rows.length > 5)
        throw new BadRequestException('Remove a route in Ride updates first (maximum 5)');
      await db.query('COMMIT');
      return { saved: true };
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    } finally {
      db.release();
    }
  }
  async remove(user: string, id: string) {
    if (typeof id !== 'string') throw new BadRequestException('Choose a route');
    await this.pool.query('DELETE FROM route_requests WHERE user_id=$1 AND id::text=$2', [user, id]);
    return { removed: true };
  }
  async updates(user: string) {
    const { rows } = await this.pool.query(
      "SELECT * FROM route_requests WHERE user_id=$1 AND created_at>=now()-interval '7 days' ORDER BY created_at DESC LIMIT 5",
      [user],
    );
    const routes = [];
    for (const r of rows) {
      const rides = await this.search(user, {
        fromLat: r.from_lat,
        fromLng: r.from_lng,
        toLat: r.to_lat,
        toLng: r.to_lng,
        seats: r.seats,
        category: r.category,
        date: r.travel_day,
        radiusKm: 25,
        limit: 3,
      });
      routes.push({
        id: r.id,
        origin: r.origin,
        destination: r.destination,
        seats: r.seats,
        date: r.travel_day,
        rides,
      });
    }
    const notices = await this.pool.query(
      'SELECT id,title,body FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10',
      [user],
    );
    return { routes, notices: notices.rows };
  }

  async one(userId: string, listingId: string, boarding?: string, alighting?: string) {
    if (!/^[a-f0-9-]{36}$/i.test(listingId)) throw new BadRequestException('Invalid ride');
    const [ride] = await this.inventory(userId, { listingId }, undefined, boarding, alighting);
    if (!ride) throw new BadRequestException('This ride is no longer available to you.');
    return ride;
  }
  search(userId: string | null, p: SearchParams) {
    return this.inventory(userId, p, p);
  }

  private async inventory(
    userId: string | null,
    p: Partial<SearchParams>,
    route?: SearchParams,
    boarding?: string,
    alighting?: string,
  ) {
    // Recheck the current allowlist even for tokens issued before preview mode.
    if (!sandbox && userId !== null && process.env.MOVEON_HEALTH_ONLY === 'true') {
      const phone = normalizePhone(process.env.MOVEON_OTP_TEST_PHONE);
      const driver = normalizePhone(process.env.MOVEON_UAT_DRIVER_PHONE);
      if (!phone || process.env.MOVEON_SEARCH_PREVIEW !== 'true')
        throw new UnauthorizedException('Search preview restricted');
      const allowed = driver
        ? await this.pool.query('SELECT 1 FROM users WHERE id=$1 AND phone IN ($2,$3)', [
            userId,
            phone,
            driver,
          ])
        : await this.pool.query('SELECT 1 FROM users WHERE id=$1 AND phone=$2', [userId, phone]);
      if (!allowed.rowCount) throw new UnauthorizedException('Search preview restricted');
    }
    if (route)
      for (const k of ['fromLat', 'fromLng', 'toLat', 'toLng'] as const)
        if (!Number.isFinite(p[k])) throw new BadRequestException(`${k} is required`);
    const radius = Math.min(Math.max(p.radiusKm ?? 10, 1), 50);
    const seats = Math.min(Math.max(p.seats ?? 1, 1), 10);
    const sort = Object.hasOwn(SORT_SQL, p.sort ?? 'best') ? (p.sort ?? 'best') : 'best';
    const limit = Math.min(Math.max(p.limit ?? 30, 1), 100);

    const args: unknown[] = route
      ? [route.fromLat, route.fromLng, route.toLat, route.toLng, userId]
      : [null, null, null, null, userId];
    const exact = !!(boarding || alighting);
    if (exact) args.push(boarding || null, alighting || null);
    const where: string[] = [];
    if (userId === null) where.push('verified = TRUE');
    if (p.listingId) {
      args.push(p.listingId);
      where.push('id=$' + args.length);
    }
    if (p.category) {
      args.push(p.category);
      where.push(`category = $${args.length}::category`);
    }
    if (p.ac) where.push("preferences->>'ac'='true'");
    if (p.kind) {
      if (!['SEAT', 'SLEEPER', 'SEMI_SLEEPER'].includes(p.kind))
        throw new BadRequestException('Invalid seat type');
      args.push(p.kind);
      where.push(`EXISTS (SELECT 1 FROM bus_layouts bl CROSS JOIN LATERAL jsonb_array_elements(bl.cells) cell
         WHERE bl.id=enriched.layout_id AND cell->>'kind'=$${args.length})`);
    }
    if (p.weekdays) {
      if (!p.weekdays.length || p.weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
        throw new BadRequestException('Invalid weekdays');
      args.push(p.weekdays);
      where.push(`EXTRACT(DOW FROM departs_at AT TIME ZONE 'Asia/Kolkata')::int=ANY($${args.length}::int[])`);
    }
    if (p.date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) throw new BadRequestException('date must be YYYY-MM-DD');
      args.push(p.date);
      where.push(
        `departs_at >= (($${args.length}::date)::timestamp AT TIME ZONE 'Asia/Kolkata') AND departs_at < ((($${args.length}::date + 1)::timestamp) AT TIME ZONE 'Asia/Kolkata')`,
      );
    }
    if (p.startMinute !== undefined || p.endMinute !== undefined) {
      const start = p.startMinute ?? 0,
        end = p.endMinute ?? 1440;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 1440 || start >= end)
        throw new BadRequestException('Choose a valid date and departure window');
      const index = args.push(start, end);
      const minutes =
        "(EXTRACT(HOUR FROM departs_at AT TIME ZONE 'Asia/Kolkata') * 60 + EXTRACT(MINUTE FROM departs_at AT TIME ZONE 'Asia/Kolkata'))";
      where.push(`${minutes} >= $${index - 1} AND ${minutes} < $${index}`);
    }
    if (Number.isFinite(p.maxPrice)) {
      args.push(p.maxPrice);
      where.push(`price_per_seat <= $${args.length}`);
    }
    if (Number.isFinite(p.minRating)) {
      args.push(p.minRating);
      where.push(`rating >= $${args.length}`);
    }
    if (p.verifiedOnly) where.push('verified = TRUE');
    args.push(route ? radius : null);
    const rIdx = args.length;
    args.push(seats);
    const sIdx = args.length;
    args.push(limit);
    const lIdx = args.length;

    const sql = `
      WITH base AS (
        SELECT l.id,l.layout_id,l.commute_series, l.category, segment.origin_name,segment.dest_name,segment.boarding,segment.alighting, l.departs_at, l.total_seats, l.price_per_seat,
               l.allows_full_vehicle, l.is_demo, l.preferences,
               CASE WHEN l.category='BUS' THEN bo.company_name ELSE concat_ws(' ',v.colour,v.make,v.model) END AS transport,
               (SELECT CASE WHEN d.status='VERIFIED' THEN d.storage_key END FROM documents d
                 WHERE d.user_id=l.publisher_id AND d.vehicle_id=l.vehicle_id AND d.doc_type='VEHICLE_PHOTO'
                 ORDER BY d.created_at DESC,d.id DESC LIMIT 1) AS picture,
               segment.pickup AS pickup_km,
               segment.drop_distance AS drop_km,
               COALESCE(l.publisher_id, bo.owner_user_id) AS owner_id,
               CASE WHEN l.category = 'BUS'
                 THEN (SELECT count(*) FROM seats s WHERE s.listing_id=l.id AND (s.state='AVAILABLE' OR (s.state='LOCKED' AND s.locked_until < now())))::int
                 ELSE l.total_seats - COALESCE((SELECT sum(b.seats_count) FROM bookings b WHERE b.listing_id=l.id
                        AND b.booking_status IN ('REQUESTED','CONFIRMED') AND b.payment_status IN ('PENDING','SUCCESS')),0)::int
               END AS available_seats,
               l.city_id
          FROM listings l LEFT JOIN bus_operators bo ON bo.id = l.operator_id
          LEFT JOIN vehicles v ON v.id=l.vehicle_id AND v.owner_id=l.publisher_id
          CROSS JOIN LATERAL (
            WITH points AS (
             SELECT null::uuid AS id,0 AS seq,l.origin_name AS name,l.origin_lat AS lat,l.origin_lng AS lng,true AS board,false AS alight
             UNION ALL SELECT id,seq,name,lat,lng,is_boarding,is_dropping FROM listing_stops WHERE listing_id=l.id
             UNION ALL SELECT null::uuid,32768,l.dest_name,l.dest_lat,l.dest_lng,false,true
            )
            SELECT a.name AS origin_name,d.name AS dest_name,a.id AS boarding,d.id AS alighting,
              haversine_km($1,$2,a.lat,a.lng) AS pickup,haversine_km($3,$4,d.lat,d.lng) AS drop_distance
            FROM points a JOIN points d ON a.seq<d.seq AND a.board AND d.alight
            WHERE ${
              exact
                ? 'a.id IS NOT DISTINCT FROM $6::uuid AND d.id IS NOT DISTINCT FROM $7::uuid'
                : route
                  ? 'haversine_km($1,$2,a.lat,a.lng)<=$' +
                    rIdx +
                    ' AND haversine_km($3,$4,d.lat,d.lng)<=$' +
                    rIdx
                  : 'a.id IS NULL AND d.id IS NULL'
            }
            ORDER BY haversine_km($1,$2,a.lat,a.lng)+haversine_km($3,$4,d.lat,d.lng),a.seq,d.seq DESC LIMIT 1
          ) segment
         WHERE l.trip_status='SCHEDULED' AND l.departs_at > now()
      ), enriched AS (
        SELECT b.*,
               (SELECT round(avg(r.rating)::numeric,2)::float8 FROM reviews r JOIN bookings rb ON rb.id=r.booking_id WHERE r.reviewee_id=b.owner_id AND r.reviewer_id=rb.passenger_id) AS rating,
               EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id=b.owner_id AND ur.status='VERIFIED' AND ur.role::text =
                  CASE b.category WHEN 'CAR_POOL' THEN 'CARPOOL_PUBLISHER' WHEN 'TAXI' THEN 'TAXI_DRIVER'
                       WHEN 'BIKE_POOL' THEN 'BIKE_PUBLISHER' WHEN 'BUS' THEN 'BUS_OPERATOR' ELSE 'CARPOOL_PUBLISHER' END) AS verified
          FROM base b
         WHERE b.owner_id IS DISTINCT FROM $5
           AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blocker_id=$5 AND ub.blocked_id=b.owner_id) OR (ub.blocker_id=b.owner_id AND ub.blocked_id=$5))
           AND (b.city_id IS NULL OR EXISTS (SELECT 1 FROM city_categories cc WHERE cc.city_id=b.city_id AND cc.category=b.category AND cc.enabled))
      )
      SELECT id, boarding,alighting,category, transport,picture,preferences->>'ac' AS ac,
        CASE WHEN commute_series IS NOT NULL THEN (
          SELECT json_agg(json_build_object('id',f.id,'at',f.departs_at) ORDER BY f.departs_at)
          FROM listings f WHERE f.commute_series=enriched.commute_series AND f.departs_at>now() AND f.trip_status='SCHEDULED'
        ) END AS departures, origin_name, dest_name, departs_at, total_seats, price_per_seat, available_seats, allows_full_vehicle,
             is_demo, rating, verified, round(pickup_km::numeric,1)::float8 AS pickup_km, round(drop_km::numeric,1)::float8 AS drop_km
        FROM enriched
       WHERE ($${rIdx}::float8 IS NULL OR (pickup_km <= $${rIdx} AND drop_km <= $${rIdx})) AND available_seats >= $${sIdx}
         ${where.length ? 'AND ' + where.join(' AND ') : ''}
       ORDER BY ${SORT_SQL[sort]}
       LIMIT $${lIdx}`;
    const { rows } = await this.pool.query(sql, args);
    const bucket=userId && process.env.S3_BUCKET ? new S3Storage():null;
    return Promise.all(rows.map(async (r) => ({
      transport:r.transport||undefined,
      vehiclePhoto:bucket && /^docs\/[0-9a-f-]+\/VEHICLE_PHOTO-[a-f0-9-]+$/.test(r.picture)
        ? await bucket.presignDownload(r.picture).catch(()=>undefined) : undefined,
      listingId: r.id,
      ac: r.ac === 'true',
      departures: r.departures,
      boarding: r.boarding,
      alighting: r.alighting,
      category: r.category,
      origin: userId ? r.origin_name : area(r.origin_name),
      destination: userId ? r.dest_name : area(r.dest_name),
      departsAt: r.departs_at,
      pricePerSeat: Number(r.price_per_seat),
      totalSeats: r.total_seats,
      availableSeats: r.available_seats,
      allowsFullVehicle: r.allows_full_vehicle,
      rating: r.rating,
      verified: r.verified,
      pickupDistanceKm: userId && route ? r.pickup_km : null,
      dropDistanceKm: userId && route ? r.drop_km : null,
      isDemo: r.is_demo,
    })));
  }
}

// Guest results never include user-entered street addresses or names.
const cities: string[] = [
  'Delhi',
  'Gurugram',
  'Noida',
  'Faridabad',
  'Sonipat',
  'Rohtak',
  'Bhiwani',
  'Jind',
  'Hisar',
  'Sirsa',
  'Panipat',
  'Karnal',
  'Kurukshetra',
  'Ambala',
  'Chandigarh',
  'Ludhiana',
  'Amritsar',
  'Dehradun',
  'Jaipur',
  'Agra',
  'Lucknow',
  'Ahmedabad',
  'Mumbai',
  'Pune',
  'Hyderabad',
  'Bengaluru',
  'Chennai',
  'Kolkata',
];
function area(label: string) {
  return (
    cities.find((city) =>
      label
        .toLowerCase()
        .split(',')
        .some((part) => part.trim().toLowerCase() === city.toLowerCase()),
    ) || 'Meeting area'
  );
}
