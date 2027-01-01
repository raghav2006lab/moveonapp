import { randomUUID } from 'node:crypto';
import { requireProfile, driverChecks, photoSubmitted } from '../profile/ride-access';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Pool } from 'pg';
import { Category, FeeRule, previewPlatformFee, DEFAULT_FEE_RULES } from '@moveon/shared';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { PlatformFeesService } from '../platform-fees/platform-fees.service';

export interface Place {
  name: string;
  lat: number;
  lng: number;
}
export interface PublishListingDto {
  locationAllowed?: boolean;
  category: Category;
  cityId: string; // required: the city ban check cannot be skipped by leaving it out
  vehicleId?: string; // required for all except BUS
  operatorId?: string; // required for BUS
  origin: Place;
  dest: Place;
  departsAt: string; // ISO
  totalSeats: number;
  pricePerSeat: number; // integer paise
  allowsFullVehicle?: boolean;
  weekdays?: number[];
  recurrenceRule?: string; // OFFICE_COMMUTE
  groupId?: string;
  preferences?: Record<string, unknown>;
  stops?: Place[];
  seatLabels?: string[]; // BUS only: one label per seat
}

/** Which VERIFIED role is needed to publish each category. */
const ROLE_FOR: Record<Category, string> = {
  CAR_POOL: 'CARPOOL_PUBLISHER',
  TAXI: 'TAXI_DRIVER',
  BIKE_POOL: 'BIKE_PUBLISHER',
  BUS: 'BUS_OPERATOR',
  OFFICE_COMMUTE: 'CARPOOL_PUBLISHER',
};

// Anti-"disguised taxi" guard for private cost-sharing categories. Configurable; needs legal review per state.
const COST_SHARE_MAX_PAISE_PER_KM = Number(process.env.COST_SHARE_MAX_PAISE_PER_KM ?? 1200); // INR 12 / km per seat
const MAX_PRIVATE_LISTINGS_PER_DAY = Number(process.env.MAX_PRIVATE_LISTINGS_PER_DAY ?? 6);
const ROAD_FACTOR = 1.3;

// Anti-abuse: a listing needs a real, payable price. A free or Re.1 listing lets two accounts farm the welcome cashback.
// Default INR 10; the database refuses anything under INR 1 regardless of this setting.
const MIN_PRICE_PER_SEAT_PAISE = Math.max(100, Number(process.env.MIN_PRICE_PER_SEAT_PAISE ?? 1000));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const validPlace = (p?: Place) =>
  !!p &&
  typeof p.name === 'string' &&
  p.name.length > 0 &&
  Number.isFinite(p.lat) &&
  p.lat >= -90 &&
  p.lat <= 90 &&
  Number.isFinite(p.lng) &&
  p.lng >= -180 &&
  p.lng <= 180;

function km(a: Place, b: Place) {
  const r = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(r(b.lat - a.lat) / 2) ** 2 +
    Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

@Injectable()
export class ListingsService {
  constructor(
    @Inject(PG_POOL) private pool: Pool,
    private fees: PlatformFeesService,
  ) {}

  async options(userId: string | null) {
    const cities = await this.pool.query(
      `SELECT c.id, c.name, c.state, cc.category FROM cities c JOIN city_categories cc ON cc.city_id=c.id
       WHERE c.active AND cc.enabled ORDER BY c.name`,
    );
    if (userId === null) return { cities: cities.rows, vehicles: [] };
    const vehicles = await this.pool.query(
      `SELECT id, registration_number AS label, vehicle_type AS type, is_commercial AS commercial FROM vehicles
       WHERE owner_id=$1 AND status='VERIFIED' ORDER BY registration_number`,
      [userId],
    );
    return { cities: cities.rows, vehicles: vehicles.rows };
  }

  async publish(userId: string, dto: PublishListingDto) {
    if (!ROLE_FOR[dto?.category]) throw new BadRequestException('Unknown category');
    if (!validPlace(dto.origin) || !validPlace(dto.dest))
      throw new BadRequestException('Valid origin and destination are required');
    if (!Number.isInteger(dto.totalSeats) || dto.totalSeats < 1 || dto.totalSeats > 60)
      throw new BadRequestException('Invalid seat count');
    if (typeof dto.cityId !== 'string' || !UUID_RE.test(dto.cityId))
      throw new BadRequestException('cityId is required');
    if (!Number.isInteger(dto.pricePerSeat) || dto.pricePerSeat < MIN_PRICE_PER_SEAT_PAISE)
      throw new BadRequestException(
        `pricePerSeat must be integer paise, at least ₹${(MIN_PRICE_PER_SEAT_PAISE / 100).toFixed(0)}`,
      );
    if (
      dto.stops !== undefined &&
      (!Array.isArray(dto.stops) ||
        dto.stops.length > 5 ||
        dto.stops.some((s) => !validPlace(s) || !s.name.trim() || s.name.length > 100))
    )
      throw new BadRequestException('Choose up to five valid stops');
    const points = [dto.origin, ...(dto.stops ?? []), dto.dest];
    if (new Set(points.map((p) => p.lat + ',' + p.lng)).size !== points.length)
      throw new BadRequestException('Choose distinct stops');
    const departs = new Date(dto.departsAt);
    if (isNaN(+departs) || departs <= new Date() || +departs > Date.now() + 90 * 864e5)
      throw new BadRequestException('departsAt must be in the future (within 90 days)');
    const days = dto.weekdays;
    if (
      days !== undefined &&
      (dto.category !== 'OFFICE_COMMUTE' ||
        !Array.isArray(days) ||
        !days.length ||
        days.length > 7 ||
        days.some((day) => !Number.isInteger(day) || day < 0 || day > 6) ||
        new Set(days).size !== days.length ||
        dto.stops?.length)
    )
      throw new BadRequestException('Select weekdays and a direct office route');
    const series = days ? randomUUID() : null;
    const departures = days
      ? Array.from({ length: 14 }, (_, i) => new Date(+departs + i * 86400000)).filter((date) =>
          days.includes(new Date(+date + 19800000).getUTCDay()),
        )
      : [departs];
    if (+departures[departures.length - 1] > Date.now() + 90 * 86400000)
      throw new BadRequestException('All trips must fall within 90 days');
    const distanceKm = km(dto.origin, dto.dest) * ROAD_FACTOR;

    return withTransaction(this.pool, async (c) => {
      await requireProfile(c, userId);
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]);
      if (dto.category !== 'BUS' && dto.locationAllowed !== true)
        throw new ForbiddenException('Allow location while using MoveOn to publish.');
      // 1. Publisher must hold the VERIFIED role for this category (checked in DB, not from the token).
      const role = await c.query(
        `SELECT 1 FROM user_roles WHERE user_id=$1 AND role=$2 AND status='VERIFIED'`,
        [userId, ROLE_FOR[dto.category]],
      );
      if (!role.rowCount) throw new ForbiddenException('Verification for this category is not complete');

      // 2. The city is mandatory and must have the category enabled (e.g. bike pool off where it is not allowed).
      //    Leaving cityId out used to skip this check entirely.
      const cc = await c.query(`SELECT enabled FROM city_categories WHERE city_id=$1 AND category=$2`, [
        dto.cityId,
        dto.category,
      ]);
      if (!cc.rows[0]?.enabled) throw new ForbiddenException('This category is not available in this city');

      let vehicleType: string | undefined;
      let operatorId: string | undefined;
      if (dto.category === 'BUS') {
        if (!dto.operatorId) throw new BadRequestException('operatorId required');
        const op = await c.query(
          `SELECT id FROM bus_operators WHERE id=$1 AND owner_user_id=$2 AND status='VERIFIED'`,
          [dto.operatorId, userId],
        );
        if (!op.rowCount) throw new ForbiddenException('Operator not verified or not yours');
        if (
          !dto.seatLabels ||
          dto.seatLabels.length !== dto.totalSeats ||
          new Set(dto.seatLabels).size !== dto.totalSeats
        )
          throw new BadRequestException('seatLabels must be unique and match totalSeats');
        operatorId = dto.operatorId;
      } else {
        if (!dto.vehicleId) throw new BadRequestException('vehicleId required');
        const v = await c.query(
          `SELECT registration_number,make,model,colour,body_style,${driverChecks},vehicle_type, is_commercial, seats, status, ${photoSubmitted} AS photo FROM vehicles WHERE id=$1 AND owner_id=$2`,
          [dto.vehicleId, userId],
        );
        const veh = v.rows[0];
        if (!veh) throw new NotFoundException('Vehicle not found');
        if (veh.status !== 'VERIFIED') throw new ForbiddenException('Vehicle is not verified');
        if ((dto.category === 'BIKE_POOL') !== (veh.vehicle_type === 'BIKE'))
          throw new BadRequestException('Select a vehicle matching the ride category');
        if (veh.vehicle_type==='MINI_TRUCK') throw new BadRequestException('Mini-trucks can only take parcels');
        const approved=await c.query(`SELECT DISTINCT ON (doc_type) doc_type,status FROM documents
          WHERE user_id=$1 AND ((doc_type='DRIVER_PHOTO' AND vehicle_id IS NULL) OR (doc_type='VEHICLE_PHOTO' AND vehicle_id=$2))
          ORDER BY doc_type,created_at DESC,id DESC`,[userId,dto.vehicleId]);
        if(approved.rowCount!==2 || approved.rows.some(r=>r.status!=='VERIFIED'))
          throw new ForbiddenException('Driver and vehicle photos require approval');
        if (!veh.photo) throw new ForbiddenException('Submit a photo of this vehicle first');
        if (
          !veh.registration_number.trim() ||
          !veh.make ||
          !veh.model ||
          !veh.colour ||
          !veh.body_style ||
          !veh.portrait
        )
          throw new ForbiddenException('Save vehicle details and submit your driver photo');
        if (veh.licence !== 'VERIFIED')
          throw new ForbiddenException('A current verified driving licence is required');
        // Separation: personal categories only with private vehicles; taxi only with commercial vehicles.
        if (dto.category === 'TAXI') {
          const proof = await c.query(
            `SELECT status,expires_on>=CURRENT_DATE AS valid FROM documents
            WHERE user_id=$1 AND doc_type='LICENCE' AND vehicle_id IS NULL AND storage_key NOT LIKE 'uat/%'
            ORDER BY created_at DESC LIMIT 1`,
            [userId],
          );
          if (!proof.rows[0]?.valid || proof.rows[0].status !== 'VERIFIED')
            throw new ForbiddenException('A verified non-sample licence is required for taxi');
        }
        if (dto.category === 'TAXI' && !veh.is_commercial)
          throw new ForbiddenException('Taxi requires a commercial vehicle');
        if (dto.category !== 'TAXI' && veh.is_commercial)
          throw new ForbiddenException('Commercial vehicles cannot be used for private cost-sharing');
        const max = dto.category === 'BIKE_POOL' ? 1 : Math.max(1, veh.seats - 1);
        if (dto.totalSeats > max)
          throw new BadRequestException(`Maximum ${max} passenger seat(s) for this vehicle`);
        vehicleType = veh.vehicle_type;

        if (dto.category !== 'TAXI') {
          const cap = Math.round(COST_SHARE_MAX_PAISE_PER_KM * distanceKm);
          if (dto.pricePerSeat > cap)
            throw new BadRequestException(
              `Contribution exceeds the cost-sharing limit for this distance (max ₹${(cap / 100).toFixed(0)} per seat). Private carpool is cost-sharing, not a taxi service.`,
            );
          const today = await c.query(
            `SELECT count(DISTINCT COALESCE(commute_series,id))::int AS n FROM listings WHERE publisher_id=$1 AND created_at::date = now()::date AND category <> 'TAXI'`,
            [userId],
          );
          if (today.rows[0].n >= MAX_PRIVATE_LISTINGS_PER_DAY)
            throw new ConflictException('Daily listing limit reached for private journeys');
        }
      }

      // 3. A fee rule must resolve (BUS has no default: operator-specific rule is mandatory).
      await this.fees.resolveRule(c, { category: dto.category, cityId: dto.cityId, vehicleType, operatorId });

      const ids: string[] = [];
      for (const departure of departures) {
        const l = await c.query(
          `INSERT INTO listings (category, publisher_id, operator_id, vehicle_id, city_id, origin_name, origin_lat, origin_lng,
           dest_name, dest_lat, dest_lng, departs_at, total_seats, price_per_seat, allows_full_vehicle, recurrence_rule, group_id, preferences, commute_series)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
          [
            dto.category,
            dto.category === 'BUS' ? null : userId,
            operatorId ?? null,
            dto.vehicleId ?? null,
            dto.cityId,
            dto.origin.name,
            dto.origin.lat,
            dto.origin.lng,
            dto.dest.name,
            dto.dest.lat,
            dto.dest.lng,
            departure,
            dto.totalSeats,
            dto.pricePerSeat,
            !!dto.allowsFullVehicle,
            days
              ? 'FREQ=WEEKLY;COUNT=' +
                departures.length +
                ';BYDAY=' +
                days.map((d) => ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][d]).join(',')
              : null,
            dto.groupId ?? null,
            JSON.stringify(dto.preferences ?? {}),
            series,
          ],
        );
        const id: string = l.rows[0].id;

        let seq = 0;
        for (const s of dto.stops ?? []) {
          if (!validPlace(s)) throw new BadRequestException('Invalid stop');
          await c.query(
            `INSERT INTO listing_stops (listing_id, seq, name, lat, lng) VALUES ($1,$2,$3,$4,$5)`,
            [id, ++seq, s.name, s.lat, s.lng],
          );
        }
        if (dto.category === 'BUS') {
          for (const label of dto.seatLabels!)
            await c.query(`INSERT INTO seats (listing_id, seat_label) VALUES ($1,$2)`, [id, label]);
        }
        ids.push(id);
      }
      return { listingId: ids[0], listingIds: ids };
    });
  }

  /** Pre-publish fee preview. Mirrors what will apply on completion. */
  async feePreview(
    category: Category,
    amount: number,
    seats: number,
    cityId?: string,
    vehicleType?: string,
    operatorId?: string,
  ) {
    if (!Number.isInteger(amount) || amount < 0 || !Number.isInteger(seats) || seats < 1)
      throw new BadRequestException('Invalid amount or seats');
    let rule: FeeRule;
    const c = await this.pool.connect();
    try {
      rule =
        category !== 'BUS'
          ? { kind: 'PERCENT', basisPoints: 500 }
          : await this.fees.resolveRule(c, { category, cityId, vehicleType, operatorId });
    } finally {
      c.release();
    }
    const r = previewPlatformFee({ category, rule, amount, seats });
    return { listedAmount: amount, platformFee: r.platformFee, youReceive: r.publisherReceives, rule };
  }
}
