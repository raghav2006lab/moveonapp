import { Inject, Injectable, BadRequestException, ConflictException } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { PlatformFeesService } from '../platform-fees/platform-fees.service';
import { SeatInventoryService } from '../seat-inventory/seat-inventory.service';
import { CashbackService } from '../cashback/cashback.service';
import { RefundsService } from '../refunds/refunds.service';
import { WalletService } from '../wallet/wallet.service';

const STALE_UNPAID_MINUTES = Number(process.env.STALE_UNPAID_MINUTES ?? 15);

/**
 * Booking, payment, trip and settlement statuses are SEPARATE.
 * - markPaymentSuccess  : records captured money, then confirms the booking or refunds it. Does NOT complete the trip.
 * - completeBooking     : verified completion -> fee, earnings ledger, settlement, cashback.
 * - cancelBooking       : releases seats, restores reserved cashback, starts a refund if paid, no fee charged.
 */
@Injectable()
export class BookingsService {
  constructor(
    @Inject(PG_POOL) private pool: Pool,
    private fees: PlatformFeesService,
    private seats: SeatInventoryService,
    private cashback: CashbackService,
    private refunds: RefundsService,
    private wallet: WalletService,
  ) {}

  /**
   * The gateway has already taken the money, so this never rejects it: the booking is either confirmed or the
   * payment is refunded (booking cancelled, seats gone, or a second charge for the same booking).
   */
  async markPaymentSuccess(bookingId: string, paymentRowId: string, gatewayPaymentId: string) {
    const out = await withTransaction(this.pool, async (c): Promise<{ idempotent: boolean; refundId: string | null }> => {
      const bq = await c.query(
        `SELECT listing_id, passenger_id, category, seats_count, booking_status, payment_status FROM bookings WHERE id=$1 FOR UPDATE`, [bookingId]);
      const b = bq.rows[0];
      if (!b) throw new BadRequestException('Booking not found');
      const pq = await c.query(`SELECT amount, gateway_payment_id FROM payments WHERE id=$1 AND booking_id=$2 FOR UPDATE`, [paymentRowId, bookingId]);
      const pay = pq.rows[0];
      if (!pay) throw new BadRequestException('Payment not found');
      if (pay.gateway_payment_id) {
        // Redelivered webhook. Hand back any refund so a failed dispatch is tried again.
        const r = await c.query(`SELECT id FROM refunds WHERE payment_id=$1`, [paymentRowId]);
        return { idempotent: true, refundId: r.rows[0]?.id ?? null };
      }

      await c.query(`UPDATE payments SET status='SUCCESS', gateway_payment_id=$2 WHERE id=$1`, [paymentRowId, gatewayPaymentId]);
      await c.query(
        `INSERT INTO ledger_entries (ledger, entry_type, amount, booking_id, reference, idempotency_key)
         VALUES ('PAYMENT_COLLECTION','CREDIT',$1,$2,'payment-success',$3)`,
        [pay.amount, bookingId, `pay-${gatewayPaymentId}`],
      );

      if (b.payment_status === 'SUCCESS') {
        return { idempotent: false, refundId: await this.refunds.initiateForPaymentInTx(c, paymentRowId, 'Duplicate payment') };
      }
      if (b.booking_status === 'REQUESTED' && (await this.claimSeats(c, bookingId, b))) {
        await c.query(`UPDATE payments SET status='FAILED' WHERE booking_id=$1 AND status='PENDING'`, [bookingId]);
        await c.query(`UPDATE bookings SET payment_status='SUCCESS', booking_status='CONFIRMED' WHERE id=$1`, [bookingId]);
        return { idempotent: false, refundId: null };
      }

      if (b.booking_status === 'REQUESTED') {
        await c.query(`UPDATE bookings SET booking_status='CANCELLED', platform_fee=0 WHERE id=$1`, [bookingId]);
        await this.seats.releaseSeats(c, bookingId);
        await this.wallet.restoreInTx(c, bookingId);
        await c.query(`UPDATE payments SET status='FAILED' WHERE booking_id=$1 AND status='PENDING'`, [bookingId]);
      }
      const refundId = await this.refunds.initiateForPaymentInTx(c, paymentRowId, 'Payment arrived after the booking could no longer be held');
      await c.query(`UPDATE bookings SET payment_status='REFUND_PROCESSING' WHERE id=$1`, [bookingId]);
      await c.query(
        `INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'REFUND','Booking not confirmed','Your payment arrived too late. A refund has been started.')`,
        [b.passenger_id]);
      return { idempotent: false, refundId };
    });
    if (out.refundId) await this.refunds.dispatchToGateway(out.refundId);
    return out;
  }

  /** True only if the seats paid for can really be given to this booking. */
  private async claimSeats(c: PoolClient, bookingId: string, b: { listing_id: string; category: string; seats_count: number }) {
    if (b.category === 'BUS') {
      await this.seats.confirmSeats(c, bookingId);
      const q = await c.query(`SELECT count(*)::int AS n FROM seats WHERE booking_id=$1 AND state='BOOKED'`, [bookingId]);
      return q.rows[0].n === b.seats_count;
    }
    // Lock the listing so two late payments cannot both take the last seat.
    const l = await c.query(`SELECT total_seats FROM listings WHERE id=$1 FOR UPDATE`, [b.listing_id]);
    const used = await c.query(
      `SELECT COALESCE(SUM(seats_count),0)::int AS n FROM bookings
        WHERE listing_id=$1 AND id<>$2 AND payment_status='SUCCESS' AND booking_status IN ('CONFIRMED','COMPLETED')`,
      [b.listing_id, bookingId]);
    return b.seats_count <= l.rows[0].total_seats - used.rows[0].n;
  }

  /** Publisher/operator confirms completion (trip OTP / end-trip). Backend then verifies. */
  async completeBooking(bookingId: string) {
    return withTransaction(this.pool, async (c) => {
      const { rows } = await c.query(
        `SELECT b.*, l.operator_id, l.publisher_id, l.city_id, v.vehicle_type
           FROM bookings b JOIN listings l ON l.id=b.listing_id
           LEFT JOIN vehicles v ON v.id=l.vehicle_id
          WHERE b.id=$1 FOR UPDATE OF b`,
        [bookingId],
      );
      const b = rows[0];
      if (!b) throw new BadRequestException('Booking not found');
      if (b.payment_status !== 'SUCCESS') throw new BadRequestException('Payment not successful');
      if (b.booking_status === 'COMPLETED') return { alreadyCompleted: true };
      if (b.booking_status !== 'CONFIRMED') throw new BadRequestException('Booking not confirmed');
      if (!b.pickup_verified_at) throw new BadRequestException('Verify pickup before completing the booking');

      // Use the frozen snapshot so admin fee changes never alter confirmed bookings.
      const rule = b.fee_rule_snapshot?.kind
        ? b.fee_rule_snapshot
        : await this.fees.resolveRule(c, { category: b.category, cityId: b.city_id, vehicleType: b.vehicle_type, operatorId: b.operator_id });
      const { platformFee, publisherReceives } = this.fees.onCompletion(b.category, rule, Number(b.base_amount), b.seats_count);

      await c.query(
        `UPDATE bookings SET booking_status='COMPLETED', completion_verified=TRUE, completed_at=now(),
                platform_fee=$2, settlement_status='PENDING' WHERE id=$1`,
        [bookingId, platformFee],
      );
      await c.query(
        `INSERT INTO settlements (booking_id, payee_user_id, operator_id, gross, platform_fee, net)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (booking_id) DO NOTHING`,
        [bookingId, b.publisher_id, b.operator_id, b.base_amount, platformFee, publisherReceives],
      );
      // The ledger refuses amounts of 0 or less. A zero fee (a 0% rule) or a zero share (a fee as large as a very
      // cheap fare) is simply not posted. Before this, such a booking could never be completed.
      const earningsLedger = b.operator_id ? 'OPERATOR_EARNINGS' : 'PUBLISHER_EARNINGS';
      if (platformFee > 0) {
        await c.query(
          `INSERT INTO ledger_entries (ledger, entry_type, amount, user_id, booking_id, reference, idempotency_key)
           VALUES ('PLATFORM_REVENUE','CREDIT',$1,NULL,$2,'platform-fee',$3)`,
          [platformFee, bookingId, `fee-${bookingId}`]);
      }
      if (publisherReceives > 0) {
        await c.query(
          `INSERT INTO ledger_entries (ledger, entry_type, amount, user_id, booking_id, reference, idempotency_key)
           VALUES ($1,'CREDIT',$2,$3,$4,'earnings',$5)`,
          [earningsLedger, publisherReceives, b.publisher_id, bookingId, `earn-${bookingId}`]);
      }

      const cb = await this.cashback.creditIfEligible(c, bookingId);
      return { alreadyCompleted: false, platformFee, publisherReceives, cashback: cb };
    });
  }

  /** After pickup is verified only an admin (dispute handling) can cancel. */
  async cancelBooking(bookingId: string, opts: { allowBoarded?: boolean } = {}) {
    const refundId = await withTransaction(this.pool, async (c) => {
      const { rows } = await c.query(`SELECT booking_status, pickup_verified_at FROM bookings WHERE id=$1 FOR UPDATE`, [bookingId]);
      if (!rows[0]) throw new BadRequestException('Booking not found');
      if (rows[0].booking_status === 'COMPLETED') throw new BadRequestException('Completed bookings cannot be cancelled');
      if (rows[0].booking_status === 'CANCELLED') return null; // idempotent
      if (rows[0].pickup_verified_at && !opts.allowBoarded)
        throw new ConflictException('The journey has started. Contact support to dispute this booking.');
      await c.query(`UPDATE bookings SET booking_status='CANCELLED', platform_fee=0 WHERE id=$1`, [bookingId]);
      await this.seats.releaseSeats(c, bookingId);
      await this.cashback.reverseForBooking(c, bookingId);
      await this.wallet.restoreInTx(c, bookingId);
      await c.query(`UPDATE payments SET status='FAILED' WHERE booking_id=$1 AND status='PENDING'`, [bookingId]);
      return this.refunds.initiateInTx(c, bookingId, 'Booking cancelled'); // null if nothing was paid
    });
    if (refundId) await this.refunds.dispatchToGateway(refundId);
    return { cancelled: true, refundId };
  }

  /**
   * Cancels unpaid bookings that have held seats/cashback too long (run by a scheduler/SQS job later).
   * Never touches bookings with a successful payment.
   */
  async expireStaleUnpaid(): Promise<number> {
    const { rows } = await this.pool.query(
      `SELECT id FROM bookings WHERE booking_status='REQUESTED' AND payment_status IN ('PENDING','FAILED')
          AND created_at < now() - ($1 || ' minutes')::interval LIMIT 200`, [String(STALE_UNPAID_MINUTES)]);
    let n = 0;
    for (const r of rows) { try { await this.cancelBooking(r.id); n++; } catch { /* continue with the rest */ } }
    return n;
  }
}
