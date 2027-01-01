import {bridge,relayEnabled} from './common/relay';
import {checkChat} from './common/chat-policy';
import {
  Body,
  Controller,
  Get,
  Post,
  Inject,
  UseGuards,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { randomUUID, randomInt } from 'crypto';
import { Pool } from 'pg';
import { PG_POOL } from './db/db.module';
import { withTransaction } from './db/tx';
import { CurrentUser, JwtAuthGuard } from './modules/auth/guards';
import type { JwtPayload } from './modules/auth/jwt';
import { sandbox, sandboxQR } from './sandbox';

type Point = { name: string; lat: number; lng: number };
type Fleet = { name: string; model: string; colour: string; plate: string; city: string; vehicle: string };
type Position = { point: Point; at: number };
type Trip = {
  lastCall?:number;
  bid?: {id:string; driver:string; amount:number; until:number};
  base?:number;
  messages?: { driver: boolean; text: string; at: number }[];
  id: string;
  passenger: string;
  driver?: string;
  kind: string;
  from: Point;
  to: Point;
  vehicle: string;
  parcel: string;
  at: number;
  created: number;
  eta: number;
  phase: string;
  amount: number;
  pin: string;
  failed: number;
  ended?: number;
  skip: string[];
};
type Store = { profiles: Record<string, Fleet>; locations: Record<string, Position>; trips: Trip[] };
const bad = (s: string): never => {
  throw new BadRequestException(s);
};
function field(v: unknown, max = 48) {
  if (typeof v !== 'string' || v.trim().length < 2 || v.trim().length > max) return bad('Check your details');
  return v.trim();
}
function point(p: any, location = false): Point {
  if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lng) || Math.abs(p.lat) > 85 || Math.abs(p.lng) > 180)
    bad('Choose a valid location');
  return { name: location ? 'Driver' : field(p.name, 200), lat: p.lat, lng: p.lng };
}
function km(a: Point, b: Point) {
  const d = Math.PI / 180;
  return (
    12742 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(((a.lat - b.lat) * d) / 2) ** 2 +
            Math.cos(a.lat * d) * Math.cos(b.lat * d) * Math.sin(((a.lng - b.lng) * d) / 2) ** 2,
        ),
      ),
    )
  );
}
function close(t: Trip, phase: string, now: number) {
  t.phase = phase;
  t.ended = now;
  t.pin = '';
  t.skip = [];
  delete t.bid;
  delete t.messages;
}
export function dispatch(s: Store, uid: string, b: any, now = Date.now()) {
  const driver = b?.role === 'driver';
  if (!driver && b?.role !== 'passenger') bad('Choose an app');
  const profile = s.profiles[uid];
  const action = b.action;
  for (const [id, l] of Object.entries(s.locations)) if (l.at < now - 90000) delete s.locations[id];
  for (const trip of s.trips) {
    if (trip.bid && (trip.bid.until <= now || !s.locations[trip.bid.driver])) delete trip.bid;
    if (!trip.ended && trip.at + (trip.phase === 'waiting' ? 15 * 60000 : 48 * 3600000) < now)
      close(trip, 'expired', now);
  }
  // Retain completed trips for history and reconciliation.
  const mine = (t: Trip) => (driver ? t.driver === uid : t.passenger === uid);
  const current = () => s.trips.find((t) => !t.ended && mine(t));
  const eligible = (t: Trip) =>
    driver &&
    profile &&
    t.passenger !== uid &&
    !t.ended &&
    t.phase === 'waiting' &&
    t.vehicle === profile.vehicle &&
    s.locations[uid] &&
    t.at <= now + 600000 &&
    !t.skip.includes(uid) &&
    km(s.locations[uid].point, t.from) <= 15;
  const active = current();
  function raised(t:Trip) {
    const cap = (t.base ?? t.amount) * 2;
    if (t.kind !== 'ride' || t.phase !== 'waiting' || b.current !== t.amount ||
        !Number.isSafeInteger(b.amount) || b.amount % 100 || b.amount <= t.amount || b.amount > cap)
      bad('Refresh the fare and choose a higher amount within twice the original fare');
    return b.amount as number;
  }
  if ((action === 'location' || action === 'heartbeat') && driver) {
    if (action === 'heartbeat' && !s.locations[uid] && !active) bad('Availability expired. Go online again.');
    if (!profile) bad('Complete driver setup first');
    s.locations[uid] = { point: point(b.position, true), at: now };
  } else if (action === 'offline' && driver) {
    if (active) bad('Cancel or finish your trip before going offline');
    delete s.locations[uid];
  } else if (action === 'request' && !driver) {
    if (active) bad('You already have an active request');
    const { kind, vehicle } = b;
    if (
      !['ride', 'local', 'intercity'].includes(kind) ||
      !(
        kind === 'ride'
          ? ['Bike', 'Auto', 'Cab']
          : kind === 'local'
            ? ['Bike', 'Auto', 'Mini-truck']
            : ['Cab', 'Mini-truck']
      ).includes(vehicle)
    )
      bad('Choose a valid service and vehicle');
    const from = point(b.from),
      to = point(b.to),
      distance = km(from, to);
    if (distance < 0.1 || distance > 3000) bad('Choose different pickup and drop points within 3,000 km');
    if (kind === 'local' && distance > 60) bad('Use intercity courier for longer deliveries');
    const at = kind === 'intercity' ? b.at : now;
    if (!Number.isSafeInteger(at) || at < now || at > now + 7 * 86400000)
      bad('Schedule within the next seven days');
    let parcel = '';
    if (kind !== 'ride') {
      const pickup = field(b.pickupCity),
        drop = field(b.dropCity);
      const same = pickup.replace(/\s+/g, '').toLowerCase() === drop.replace(/\s+/g, '').toLowerCase();
      if ((kind === 'local') !== same)
        bad('Use local parcel for one city and intercity for different cities.');
      parcel = (same ? pickup : pickup + ' → ' + drop) + ' · ' + field(b.parcel, 140);
    }
    if (kind === 'intercity' && from.name.toLowerCase() === to.name.toLowerCase())
      bad('Choose two different cities');
    const rate = vehicle === 'Bike' ? 8 : vehicle === 'Auto' ? 11 : vehicle === 'Cab' ? 16 : 24;
    const amount = Math.round(30 + distance * 1.25 * rate) * 100;
    s.trips.unshift({
      id: randomUUID(),
      passenger: uid,
      kind,
      from,
      to,
      vehicle,
      parcel,
      at,
      created: now,
      eta: at + Math.ceil(8 + (distance * 75) / (kind === 'intercity' ? 50 : 22)) * 60000,
      phase: 'waiting',
      amount, base:amount,
      pin: String(randomInt(1000, 10000)),
      failed: 0,
      skip: [],
    });
  } else if (driver && (action === 'accept' || action === 'decline' || action === 'bid')) {
    const t = s.trips.find((t) => t.id === b.id);
    if (active || !t || !eligible(t)) return bad('Request no longer available. Refresh your offers.');
    if (action === 'decline') {
      t.skip.push(uid);
      if(t.bid?.driver === uid) delete t.bid;
    } else if (action === 'bid') {
      if (t.bid) bad('A fare offer is already under review');
      t.bid = {id:randomUUID(), driver:uid, amount:raised(t), until:now+60000};
    } else {
      if (b.current !== t.amount) bad('Fare changed. Check the latest request.');
      delete t.bid;
      t.driver = uid;
      t.phase = 'accepted';
    }
  } else if (action !== 'status') {
    if (!active || active.id !== b.id) return bad('Trip changed. Refresh and try again.');
    if (!driver && action === 'raise' && active.phase==='waiting') {
      if(now < active.created+30000) bad('Give nearby drivers 30 seconds to respond');
      const amount=raised(active);
      active.base ??= active.amount;
      active.amount=amount;
      active.skip=[];
      delete active.bid;
    } else if (!driver && active.phase==='waiting' && (action==='agree'||action==='reject')) {
      const bid=active.bid;
      if(!bid || b.bidId!==bid.id) return bad('Offer expired or changed');
      if(action==='agree'){
        const d=bid.driver;
        if(!s.locations[d] || km(s.locations[d].point,active.from)>15 ||
           s.profiles[d]?.vehicle!==active.vehicle || s.trips.some(t=>!t.ended&&t.driver===d))
          return bad('Driver no longer available');
        active.amount=bid.amount;
        active.driver=d;
        active.phase='accepted';
      }
      delete active.bid;
    } else if (action === 'message' && active.driver) {
      const messages = (active.messages ??= []);
      if (messages.length && now - messages[messages.length - 1].at < 750)
        bad('Wait a moment before sending again');
      if (typeof b.text !== 'string' || !b.text.trim() || b.text.length > 300) bad('Enter a short message');
      checkChat(b.text);
      messages.push({ driver, text: b.text.trim(), at: now });
      active.messages = messages.slice(-40);
    } else if (action === 'cancel' && active.phase !== 'riding') close(active, 'cancelled', now);
    else if (driver && action === 'start' && active.phase === 'accepted') {
      if (active.failed >= 5) bad('Too many attempts. Cancel and request again.');
      if (active.pin !== b.pin) {
        active.failed++;
        bad('Incorrect pickup PIN');
      }
      active.phase = 'riding';
      active.pin = '';
    } else if (driver && action === 'finish' && active.phase === 'riding') close(active, 'completed', now);
    else bad('Unavailable at this stage');
  }
  const trip = current();
  function present(t: Trip) {
    const { passenger, driver: assigned, skip, pin, failed, bid, lastCall, ...view } = t;
    const info = assigned ? s.profiles[assigned] : null;
    return {
      ...view,
      canCall:!!assigned && !t.ended && relayEnabled() && (!lastCall || lastCall+60000<=now),
      bid:bid && !driver ? {id:bid.id,amount:bid.amount,until:bid.until} : undefined,
      canRaise:!driver && t.kind==='ride' && t.phase==='waiting' && now>=t.created+30000 && t.amount+1000<=(t.base??t.amount)*2,
      pin: !driver && t.phase === 'accepted' ? pin : undefined,
      driver:
        !t.ended && info
          ? { name: info.name, model: info.model, plate: info.plate, colour: info.colour }
          : undefined,
      position: !t.ended && assigned ? s.locations[assigned]?.point : undefined,
    };
  }
  const offers =
    driver && !trip
      ? s.trips
          .filter(eligible)
          .sort((a, b) => km(s.locations[uid].point, a.from) - km(s.locations[uid].point, b.from))
          .slice(0, 5)
          .map((t) => ({
            id: t.id,
            vehicle: t.vehicle,
            kind: t.kind,
            amount: t.amount,
            canBid:t.kind==='ride' && !t.bid && t.amount+1000<=(t.base??t.amount)*2,
            pending:t.bid?.driver===uid,
            at: t.at,
            km: Math.round(km(s.locations[uid].point, t.from) * 10) / 10,
            distance: Math.ceil(km(t.from, t.to)),
          }))
      : [];
  return {
    online: driver && !!s.locations[uid],
    position: driver ? s.locations[uid]?.point : undefined,
    offers,
    trip: trip ? present(trip) : null,
    history: s.trips
      .filter((t) => t.ended && mine(t))
      .sort((a, b) => b.ended! - a.ended!)
      .map(present),
  };
}

@Controller('dispatch')
@UseGuards(JwtAuthGuard)
export class DispatchController {
  constructor(@Inject(PG_POOL) private pool: Pool) {}
  @Get('profile') profile(@CurrentUser() u: JwtPayload) {
    return this.run(u.sub, { action: 'profile' });
  }
  @Post('profile') save(@CurrentUser() u: JwtPayload, @Body() body: any) {
    return this.run(u.sub, { ...body, action: 'save' });
  }
  @Post() update(@CurrentUser() u: JwtPayload, @Body() body: any) {
    return this.run(u.sub, {
      ...body,
      action:
        typeof body?.action === 'string' && !['save', 'profile'].includes(body.action)
          ? body.action
          : 'status',
    });
  }
  async run(uid: string, b: any) {
    if (!sandbox) throw new ForbiddenException();
    const result = await withTransaction(this.pool, async (c) => {
      const user = (await c.query('SELECT phone,flagged_duplicate FROM users WHERE id=$1', [uid])).rows[0];
      if (!user || user.flagged_duplicate) throw new ForbiddenException('Account unavailable');
      const state = (await c.query('SELECT state FROM instant_trial WHERE id=1 FOR UPDATE')).rows[0].state;
      const s: Store = (state.v2 ??= { profiles: {}, locations: {}, trips: [] });
      const before = JSON.stringify(s);
      let output: any;
      try {
        if (b.action === 'save' || b.action === 'profile' || b.role==='driver' || b.action==='agree') {
          const candidate=b.action==='agree'?s.trips.find(t=>t.id===b.id && t.passenger===uid)?.bid?.driver:uid;
          if(!candidate) return bad('Offer no longer available');
          const previous=s.profiles[candidate];
          const plate=b.action==='save'?field(b.plate):previous?.plate;
          const row=plate && (await c.query(`
            SELECT u.full_name AS name,v.registration_number AS plate,v.make||' '||v.model AS model,v.colour,
              CASE v.vehicle_type WHEN 'BIKE' THEN 'Bike' WHEN 'AUTO' THEN 'Auto'
                WHEN 'MINI_TRUCK' THEN 'Mini-truck' ELSE 'Cab' END AS vehicle
            FROM vehicles v JOIN users u ON u.id=v.owner_id
            JOIN user_roles r ON r.user_id=u.id AND r.status='VERIFIED'
              AND r.role::text=CASE WHEN v.vehicle_type='BIKE' THEN 'BIKE_PUBLISHER' ELSE 'TAXI_DRIVER' END
            WHERE v.owner_id=$1 AND v.registration_number=$2 AND v.status='VERIFIED'
            AND NOT u.flagged_duplicate AND u.full_name IS NOT NULL AND u.email IS NOT NULL
            AND v.make IS NOT NULL AND v.model IS NOT NULL AND v.colour IS NOT NULL
            AND (v.vehicle_type='BIKE' OR (v.is_commercial AND v.vehicle_type IN ('CAR','SUV','VAN','AUTO','MINI_TRUCK')))
            AND NOT EXISTS (
              SELECT FROM unnest(ARRAY['ID','LICENCE','DRIVER_PHOTO','RC','INSURANCE','VEHICLE_PHOTO','PERMIT']) AS req(k)
              WHERE (k<>'PERMIT' OR v.is_commercial) AND NOT COALESCE((
                SELECT d.status='VERIFIED' AND d.storage_key NOT LIKE 'uat/%' AND
                  (d.expires_on>=CURRENT_DATE OR (d.expires_on IS NULL AND k NOT IN ('LICENCE','INSURANCE','PERMIT')))
                FROM documents d WHERE d.user_id=u.id AND d.doc_type::text=k
                  AND d.vehicle_id IS NOT DISTINCT FROM CASE WHEN k IN ('ID','LICENCE','DRIVER_PHOTO') THEN NULL ELSE v.id END
                ORDER BY d.created_at DESC,d.id DESC LIMIT 1),false))
          `,[candidate,plate])).rows[0];
          if(b.action==='save'){
            if(s.trips.some(t=>!t.ended&&t.driver===uid)) bad('Finish your trip before editing');
            if(!row) bad('Select an approved vehicle with current documents and photos');
            s.profiles[uid]={...row,city:field(b.city)};
            delete s.locations[uid];
          } else if (row && previous) s.profiles[candidate]={...row,city:previous.city};
          else {
            delete s.locations[candidate];
            delete s.profiles[candidate];
            if(b.action==='agree') bad('Driver approval changed. Keep searching.');
          }
        }
        if (b.action === 'save' || b.action === 'profile') {
          output={profile:s.profiles[uid]??null};
        } else if (b.action==='call') {
          const trip=s.trips.find(t=>t.id===b.id && t.driver && !t.ended &&
            ['accepted','riding'].includes(t.phase) && (t.driver===uid || t.passenger===uid));
          if(!trip || !relayEnabled() || trip.at+48*3600000<Date.now()) throw new ForbiddenException('Call unavailable');
          if(trip.lastCall && Date.now()-trip.lastCall<60000) return bad('Wait a minute before calling again');
          const other=trip.driver===uid?trip.passenger:trip.driver;
          const recipient=(await c.query('SELECT phone FROM users WHERE id=$1 AND NOT flagged_duplicate',[other])).rows[0];
          if(!recipient) throw new ForbiddenException();
          trip.lastCall=Date.now();
          output={from:user.phone,to:recipient.phone};
        } else if (b.action === 'qr') {
          const t = s.trips.find(
            (t) => t.id === b.id && (t.driver === uid || t.passenger === uid) && t.phase === 'completed',
          );
          if (!t) throw new ForbiddenException();
          output = { id: t.id, amount: t.amount };
        } else output = dispatch(s, uid, b);
      } catch (e) {
        if (!(e instanceof BadRequestException)) throw e;
        output = e;
      }
      if (JSON.stringify(s) !== before)
        await c.query("UPDATE instant_trial SET state=jsonb_set(state,'{v2}',$1::jsonb) WHERE id=1", [
          JSON.stringify(s),
        ]);
      return output;
    });
    if (result instanceof BadRequestException) throw result;
    if(b.action==='call') return bridge(result.from,result.to);
    if (b.action === 'qr') return { qr: await sandboxQR(result.id, result.amount) };
    return result;
  }
}
