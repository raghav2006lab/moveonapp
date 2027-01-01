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
  delete t.messages;
}
export function dispatch(s: Store, uid: string, b: any, now = Date.now()) {
  const driver = b?.role === 'driver';
  if (!driver && b?.role !== 'passenger') bad('Choose an app');
  const profile = s.profiles[uid];
  const action = b.action;
  for (const [id, l] of Object.entries(s.locations)) if (l.at < now - 90000) delete s.locations[id];
  for (const trip of s.trips) {
    if (!trip.ended && trip.at + (trip.phase === 'waiting' ? 15 * 60000 : 48 * 3600000) < now)
      close(trip, 'expired', now);
  }
  s.trips = s.trips.filter((t) => !t.ended || now - t.ended < 30 * 86400000);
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
      amount,
      pin: String(randomInt(1000, 10000)),
      failed: 0,
      skip: [],
    });
  } else if (driver && (action === 'accept' || action === 'decline')) {
    const t = s.trips.find((t) => t.id === b.id);
    if (active || !t || !eligible(t)) return bad('Request no longer available. Refresh your offers.');
    if (action === 'decline') t.skip.push(uid);
    else {
      t.driver = uid;
      t.phase = 'accepted';
    }
  } else if (action !== 'status') {
    if (!active || active.id !== b.id) return bad('Trip changed. Refresh and try again.');
    if (action === 'message' && active.driver) {
      const messages = (active.messages ??= []);
      if (messages.length && now - messages[messages.length - 1].at < 750)
        bad('Wait a moment before sending again');
      if (typeof b.text !== 'string' || !b.text.trim() || b.text.length > 300) bad('Enter a short message');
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
    const { passenger, driver: assigned, skip, pin, failed, ...view } = t;
    const info = assigned ? s.profiles[assigned] : null;
    return {
      ...view,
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
  @Post('carpool')
  async carpool(@CurrentUser() u: JwtPayload) {
    if (!sandbox) throw new ForbiddenException();
    return withTransaction(this.pool, async (c) => {
      const user = (
        await c.query('SELECT id FROM users WHERE id=$1 AND NOT flagged_duplicate FOR UPDATE', [u.sub])
      ).rows[0];
      if (!user) throw new ForbiddenException();
      const reg = 'TEST-' + u.sub.replace(/-/g, '').slice(0, 12);
      const v = (
        await c.query(
          `INSERT INTO vehicles(owner_id,registration_number,vehicle_type,seats,is_commercial,status,make,model,colour,body_style)
      VALUES($1,$2,'CAR',4,false,'VERIFIED','Test','Sedan','White','Sedan')
      ON CONFLICT(registration_number) DO UPDATE SET registration_number=EXCLUDED.registration_number WHERE vehicles.owner_id=$1 RETURNING id`,
          [u.sub, reg],
        )
      ).rows[0];
      if (!v) throw new ForbiddenException();
      await c.query(
        "INSERT INTO user_roles(user_id,role,status) VALUES($1,'CARPOOL_PUBLISHER','VERIFIED') ON CONFLICT DO NOTHING",
        [u.sub],
      );
      for (const doc of ['LICENCE', 'DRIVER_PHOTO', 'VEHICLE_PHOTO']) {
        await c.query(
          `INSERT INTO documents(user_id,vehicle_id,doc_type,storage_key,status,expires_on)
       SELECT $1,$2,$3,$4,'VERIFIED',CURRENT_DATE+30 WHERE NOT EXISTS
        (SELECT 1 FROM documents WHERE user_id=$1 AND storage_key=$4 AND expires_on>=CURRENT_DATE)`,
          [u.sub, doc === 'VEHICLE_PHOTO' ? v.id : null, doc, 'uat/sample/' + u.sub + '/' + doc],
        );
      }
      return { id: v.id };
    });
  }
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
        if (b.action === 'save' || b.action === 'profile') {
          if (b.action === 'save') {
            if (s.trips.some((t) => !t.ended && t.driver === uid)) bad('Finish your trip before editing');
            if (
              !['Cab', 'Auto', 'Bike', 'Mini-truck'].includes(b.vehicle) ||
              b.simulateDocuments !== true ||
              !/^DEMO-[A-Z0-9]{1,8}$/.test(field(b.plate))
            )
              bad('Check test registration and documents');
            s.profiles[uid] = {
              name: field(b.name),
              model: field(b.model),
              colour: field(b.colour),
              city: field(b.city),
              plate: b.plate,
              vehicle: b.vehicle,
            };
            delete s.locations[uid];
          }
          output = {
            profile:
              s.profiles[uid] ?? state.driverProfiles?.[uid] ?? state.driverProfiles?.['sim:' + uid] ?? null,
            simulated: true,
            last4: user.phone.slice(-4),
          };
          if (output.profile && !s.profiles[uid]) s.profiles[uid] = output.profile;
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
    if (b.action === 'qr') return { qr: await sandboxQR(result.id, result.amount) };
    return result;
  }
}
