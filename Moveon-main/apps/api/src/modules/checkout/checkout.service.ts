import { requireProfile } from '../profile/ride-access';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { PlatformFeesService } from '../platform-fees/platform-fees.service';
import { WalletService } from '../wallet/wallet.service';

export interface CreateBookingDto {
  extraDates?: string[];
  listingId: string;
  boarding?: string;
  alighting?: string;
  seats: number;
  seatLabels?: string[]; // required for BUS
  fullVehicle?: boolean;
  applyCashback?: boolean;
  idempotencyKey: string;
}

const MIN_PAYABLE = 100; // INR 1 — gateways reject zero-amount orders

@Injectable()
export class CheckoutService {
  constructor(
    @Inject(PG_POOL) private pool: Pool,
    private fees: PlatformFeesService,
    private wallet: WalletService,
  ) {}

  /**
   * Price is ALWAYS computed server-side from the listing. The client never sends an amount.
   * The fee rule is frozen onto the booking so later admin changes cannot alter it.
   * Cashback applied reduces what the passenger pays; the publisher still earns on the full listed amount
   * (cashback is platform-funded marketing spend).
   */
  async createBooking(passengerId: string, dto: CreateBookingDto) {
    if (
      !dto?.listingId ||
      !dto.idempotencyKey ||
      dto.idempotencyKey.length < 8 ||
      dto.idempotencyKey.length > 100
    )
      throw new BadRequestException('listingId and idempotencyKey (8-100 chars) are required');
    if (!Number.isInteger(dto.seats) || dto.seats < 1 || dto.seats > 10)
      throw new BadRequestException('seats must be 1-10');
    const extra = dto.extraDates ?? [];
    if (
      !Array.isArray(extra) ||
      extra.length > 13 ||
      extra.some((id) => typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) ||
      new Set([dto.listingId, ...extra].map((id) => String(id).toLowerCase())).size !== extra.length + 1
    )
      throw new BadRequestException('Invalid commute dates');
    return withTransaction(this.pool, async (c) => {
      const ids = [dto.listingId, ...extra];
      if (extra.length) {
        if (dto.applyCashback || dto.fullVehicle || dto.boarding || dto.alighting)
          throw new BadRequestException('Choose direct commute seats');
        const trips = await c.query(
          `SELECT id,commute_series,price_per_seat FROM listings WHERE id=ANY($1::uuid[]) AND category='OFFICE_COMMUTE' ORDER BY id FOR UPDATE`,
          [ids],
        );
        const first = trips.rows[0];
        if (
          trips.rows.length !== ids.length ||
          !first?.commute_series ||
          trips.rows.some(
            (x) => x.commute_series !== first.commute_series || x.price_per_seat !== first.price_per_seat,
          )
        )
          throw new BadRequestException('Choose departures from the same commute');
      }
      const bookings = [];
      for (const id of ids)
        bookings.push(
          await this.reserve(
            c,
            passengerId,
            { ...dto, listingId: id },
            passengerId + ':' + dto.idempotencyKey + (id === dto.listingId ? '' : ':' + id),
          ),
        );
      return {
        bookingId: bookings[0].id,
        bookingIds: bookings.map((b) => b.id),
        payable: bookings.reduce((n, b) => n + b.payable, 0),
        replay: bookings.every((b) => b.replay),
      };
    });
  }
  private async reserve(c: PoolClient, passengerId: string, dto: CreateBookingDto, key: string) {
    const dup = await c.query(`SELECT id, listing_id, payable FROM bookings WHERE idempotency_key=$1`, [key]);
    if (dup.rows[0] && dup.rows[0].listing_id !== dto.listingId)
      throw new ConflictException('Booking key used for a different ride');
    if (dup.rows[0])
      return { id: dup.rows[0].id as string, payable: Number(dup.rows[0].payable), replay: true };
    await requireProfile(c, passengerId);

    const lq = await c.query(
      `SELECT l.*, bo.owner_user_id AS operator_owner, v.vehicle_type FROM listings l LEFT JOIN bus_operators bo ON bo.id=l.operator_id LEFT JOIN vehicles v ON v.id=l.vehicle_id WHERE l.id=$1 FOR UPDATE OF l`,
      [dto.listingId],
    );
    const l = lq.rows[0];
    if (!l) throw new NotFoundException('Listing not found');
    if (l.trip_status !== 'SCHEDULED' || new Date(l.departs_at) <= new Date())
      throw new ConflictException('This journey is no longer bookable');
    if (l.publisher_id === passengerId || l.operator_owner === passengerId)
      throw new ForbiddenException('You cannot book your own listing');

    if (dto.boarding || dto.alighting) {
      const stops = await c.query(
        'SELECT id,seq,is_boarding,is_dropping FROM listing_stops WHERE listing_id=$1',
        [l.id],
      );
      const start = dto.boarding ? stops.rows.find((s) => s.id === dto.boarding && s.is_boarding)?.seq : 0;
      const end = dto.alighting
        ? stops.rows.find((s) => s.id === dto.alighting && s.is_dropping)?.seq
        : 32768;
      if (!(start < end)) throw new BadRequestException('Choose valid stops in travel order');
    }
    if (l.city_id) {
      const cc = await c.query(`SELECT enabled FROM city_categories WHERE city_id=$1 AND category=$2`, [
        l.city_id,
        l.category,
      ]);
      if (!cc.rows[0]?.enabled) throw new ForbiddenException('This category is not available in this city');
    }

    let seats = dto.seats;
    if (dto.fullVehicle) {
      if (!l.allows_full_vehicle)
        throw new BadRequestException('Full-vehicle booking is not offered for this listing');
      seats = l.total_seats;
    }

    if (l.category === 'BUS') {
      if (!dto.seatLabels || dto.seatLabels.length !== seats)
        throw new BadRequestException('Select exactly one seat label per passenger');
    } else {
      const used = await c.query(
        `SELECT COALESCE(SUM(seats_count),0)::int AS n FROM bookings
            WHERE listing_id=$1 AND booking_status IN ('REQUESTED','CONFIRMED') AND payment_status IN ('PENDING','SUCCESS')`,
        [l.id],
      );
      if (seats > l.total_seats - used.rows[0].n) throw new ConflictException('Not enough seats available');
    }

    const rule =
      l.category !== 'BUS'
        ? { kind: 'PERCENT', basisPoints: 500 }
        : await this.fees.resolveRule(c, {
            category: l.category,
            cityId: l.city_id ?? undefined,
            vehicleType: l.vehicle_type ?? undefined,
            operatorId: l.operator_id ?? undefined,
          });
    const base = Number(l.price_per_seat) * seats;
    const taxes = 0; // TODO: GST per category/city configuration
    const gross = base + taxes;

    const bookingId = randomUUID();
    await c.query(
      `INSERT INTO bookings (id, listing_id, passenger_id, category, seats_count, full_vehicle, base_amount, taxes, payable, fee_rule_snapshot, idempotency_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        bookingId,
        l.id,
        passengerId,
        l.category,
        seats,
        !!dto.fullVehicle,
        base,
        taxes,
        gross,
        JSON.stringify(rule),
        key,
      ],
    );

    let cashbackApplied = 0;
    if (dto.applyCashback) {
      cashbackApplied = await this.wallet.reserveInTx(
        c,
        passengerId,
        Math.max(0, gross - MIN_PAYABLE),
        bookingId,
      );
      if (cashbackApplied > 0)
        await c.query(`UPDATE bookings SET cashback_applied=$2, payable=$3 WHERE id=$1`, [
          bookingId,
          cashbackApplied,
          gross - cashbackApplied,
        ]);
    }
    const payable = gross - cashbackApplied;
    await c.query(`INSERT INTO payments (booking_id, amount, idempotency_key) VALUES ($1,$2,$3)`, [
      bookingId,
      payable,
      `pay-init-${bookingId}`,
    ]);
    if (l.category === 'BUS') {
      const seatsBooked = await c.query(
        "UPDATE seats SET state='BOOKED',booking_id=$1,locked_until=NULL WHERE listing_id=$2 AND seat_label=ANY($3) AND (state='AVAILABLE' OR (state='LOCKED' AND locked_until<now()))",
        [bookingId, l.id, dto.seatLabels],
      );
      if (seatsBooked.rowCount !== seats) throw new ConflictException('Seat unavailable');
    }
    await c.query("UPDATE bookings SET booking_status='CONFIRMED' WHERE id=$1", [bookingId]);
    if (dto.boarding || dto.alighting)
      await c.query('UPDATE bookings SET boarding_stop=$2,alighting_stop=$3 WHERE id=$1', [
        bookingId,
        dto.boarding || null,
        dto.alighting || null,
      ]);
    await c.query(
      `INSERT INTO notifications(user_id,kind,title,body)
        VALUES ($1,'BOOKING','Ride confirmed','Your booking is in My Rides.'),
        ($2,'BOOKING','New passenger','Open My Rides → Published to see the booking.')`,
      [passengerId, l.publisher_id || l.operator_owner],
    );
    return { id: bookingId, payable, replay: false };
  }
}
