import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { PlatformFeesService } from '../platform-fees/platform-fees.service';
import { SeatInventoryService } from '../seat-inventory/seat-inventory.service';
import { WalletService } from '../wallet/wallet.service';
import { PAYMENT_GATEWAY, PaymentGateway } from './payment.gateway';

export interface CreateBookingDto {
  listingId: string;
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
    @Inject(PAYMENT_GATEWAY) private gateway: PaymentGateway,
    private fees: PlatformFeesService,
    private seatInv: SeatInventoryService,
    private wallet: WalletService,
  ) {}

  /**
   * Price is ALWAYS computed server-side from the listing. The client never sends an amount.
   * The fee rule is frozen onto the booking so later admin changes cannot alter it.
   * Cashback applied reduces what the passenger pays; the publisher still earns on the full listed amount
   * (cashback is platform-funded marketing spend).
   */
  async createBooking(passengerId: string, dto: CreateBookingDto) {
    if (!dto?.listingId || !dto.idempotencyKey || dto.idempotencyKey.length < 8 || dto.idempotencyKey.length > 100)
      throw new BadRequestException('listingId and idempotencyKey (8-100 chars) are required');
    if (!Number.isInteger(dto.seats) || dto.seats < 1 || dto.seats > 10) throw new BadRequestException('seats must be 1-10');
    const key = `${passengerId}:${dto.idempotencyKey}`;

    const created = await withTransaction(this.pool, async (c) => {
      const dup = await c.query(`SELECT id, payable FROM bookings WHERE idempotency_key=$1`, [key]);
      if (dup.rows[0]) return { id: dup.rows[0].id as string, payable: Number(dup.rows[0].payable), replay: true, needsSeatLock: false };

      const lq = await c.query(
        `SELECT l.*, v.vehicle_type FROM listings l LEFT JOIN vehicles v ON v.id=l.vehicle_id WHERE l.id=$1 FOR UPDATE OF l`, [dto.listingId]);
      const l = lq.rows[0];
      if (!l) throw new NotFoundException('Listing not found');
      if (l.trip_status !== 'SCHEDULED' || new Date(l.departs_at) <= new Date()) throw new ConflictException('This journey is no longer bookable');
      if (l.publisher_id === passengerId) throw new ForbiddenException('You cannot book your own listing');

      if (l.city_id) {
        const cc = await c.query(`SELECT enabled FROM city_categories WHERE city_id=$1 AND category=$2`, [l.city_id, l.category]);
        if (!cc.rows[0]?.enabled) throw new ForbiddenException('This category is not available in this city');
      }

      let seats = dto.seats;
      if (dto.fullVehicle) {
        if (!l.allows_full_vehicle) throw new BadRequestException('Full-vehicle booking is not offered for this listing');
        seats = l.total_seats;
      }

      if (l.category === 'BUS') {
        if (!dto.seatLabels || dto.seatLabels.length !== seats) throw new BadRequestException('Select exactly one seat label per passenger');
      } else {
        const used = await c.query(
          `SELECT COALESCE(SUM(seats_count),0)::int AS n FROM bookings
            WHERE listing_id=$1 AND booking_status IN ('REQUESTED','CONFIRMED') AND payment_status IN ('PENDING','SUCCESS')`, [l.id]);
        if (seats > l.total_seats - used.rows[0].n) throw new ConflictException('Not enough seats available');
      }

      const rule = await this.fees.resolveRule(c, { category: l.category, cityId: l.city_id ?? undefined, vehicleType: l.vehicle_type ?? undefined, operatorId: l.operator_id ?? undefined });
      const base = Number(l.price_per_seat) * seats;
      const taxes = 0; // TODO: GST per category/city configuration
      const gross = base + taxes;

      const bookingId = randomUUID();
      await c.query(
        `INSERT INTO bookings (id, listing_id, passenger_id, category, seats_count, full_vehicle, base_amount, taxes, payable, fee_rule_snapshot, idempotency_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [bookingId, l.id, passengerId, l.category, seats, !!dto.fullVehicle, base, taxes, gross, JSON.stringify(rule), key]);

      let cashbackApplied = 0;
      if (dto.applyCashback) {
        cashbackApplied = await this.wallet.reserveInTx(c, passengerId, Math.max(0, gross - MIN_PAYABLE), bookingId);
        if (cashbackApplied > 0)
          await c.query(`UPDATE bookings SET cashback_applied=$2, payable=$3 WHERE id=$1`, [bookingId, cashbackApplied, gross - cashbackApplied]);
      }
      const payable = gross - cashbackApplied;
      await c.query(`INSERT INTO payments (booking_id, amount, idempotency_key) VALUES ($1,$2,$3)`, [bookingId, payable, `pay-init-${bookingId}`]);
      return { id: bookingId, payable, replay: false, needsSeatLock: l.category === 'BUS' };
    });

    if (created.replay) return { bookingId: created.id, payable: created.payable, replay: true };

    if (created.needsSeatLock) {
      try {
        await this.seatInv.lockSeats(dto.listingId, dto.seatLabels!, created.id);
      } catch (e) {
        await this.cancelUnpaid(created.id);
        throw e;
      }
    }

    const pay = await this.pool.query(`SELECT id FROM payments WHERE booking_id=$1 AND status='PENDING' ORDER BY created_at DESC LIMIT 1`, [created.id]);
    const { orderId } = await this.gateway.createOrder({ amount: created.payable, bookingId: created.id, paymentId: pay.rows[0].id });
    await this.pool.query(`UPDATE payments SET gateway_order_id=$2 WHERE id=$1`, [pay.rows[0].id, orderId]);
    return { bookingId: created.id, payable: created.payable, orderId, replay: false };
  }

  /** Seat lock failed: cancel and give back any reserved cashback. */
  private async cancelUnpaid(bookingId: string) {
    await withTransaction(this.pool, async (c) => {
      await c.query(`UPDATE bookings SET booking_status='CANCELLED', payment_status='FAILED' WHERE id=$1`, [bookingId]);
      await c.query(`UPDATE payments SET status='FAILED' WHERE booking_id=$1 AND status='PENDING'`, [bookingId]);
      await this.wallet.restoreInTx(c, bookingId);
    });
  }

  /** New payment attempt after a failure. Only the booking's passenger; booking must still be REQUESTED. */
  async retryPayment(passengerId: string, bookingId: string) {
    return withTransaction(this.pool, async (c) => {
      const q = await c.query(`SELECT passenger_id, booking_status, payment_status, payable FROM bookings WHERE id=$1 FOR UPDATE`, [bookingId]);
      const b = q.rows[0];
      if (!b) throw new NotFoundException('Booking not found');
      if (b.passenger_id !== passengerId) throw new ForbiddenException('Not allowed');
      if (b.booking_status !== 'REQUESTED' || b.payment_status === 'SUCCESS') throw new ConflictException('Payment cannot be retried');
      await c.query(`UPDATE payments SET status='FAILED' WHERE booking_id=$1 AND status='PENDING'`, [bookingId]); // supersede stale attempt
      const p = await c.query(
        `INSERT INTO payments (booking_id, amount, idempotency_key) VALUES ($1,$2, $3) RETURNING id`,
        [bookingId, b.payable, `pay-retry-${bookingId}-${Date.now()}`]);
      await c.query(`UPDATE bookings SET payment_status='PENDING' WHERE id=$1`, [bookingId]);
      const { orderId } = await this.gateway.createOrder({ amount: Number(b.payable), bookingId, paymentId: p.rows[0].id });
      await c.query(`UPDATE payments SET gateway_order_id=$2 WHERE id=$1`, [p.rows[0].id, orderId]);
      return { bookingId, orderId };
    });
  }
}
