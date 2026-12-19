import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';

export interface RefundGateway {
  refund(p: { gatewayPaymentId: string; amount: number; refundId: string }): Promise<{ gatewayRefundId: string }>;
}
export const REFUND_GATEWAY = 'REFUND_GATEWAY';

/** Dev stub. Replace with the real gateway refund API. */
export class DevRefundGateway implements RefundGateway {
  async refund(p: { gatewayPaymentId: string; amount: number; refundId: string }) {
    return { gatewayRefundId: `dev_refund_${p.refundId}` };
  }
}

@Injectable()
export class RefundsService {
  constructor(@Inject(PG_POOL) private pool: Pool, @Inject(REFUND_GATEWAY) private gw: RefundGateway) {}

  /**
   * Starts a full refund for a paid booking INSIDE the caller's transaction.
   * Cancellation fees (if lawfully disclosed) are a future configurable policy; default is full refund.
   * Returns refundId (or null if nothing was paid).
   */
  async initiateInTx(c: PoolClient, bookingId: string, reason: string): Promise<string | null> {
    const pq = await c.query(
      `SELECT id FROM payments WHERE booking_id=$1 AND status='SUCCESS' FOR UPDATE`, [bookingId]);
    if (!pq.rows[0]) return null;
    const refundId = await this.initiateForPaymentInTx(c, pq.rows[0].id, reason);
    await c.query(`UPDATE bookings SET payment_status='REFUND_PROCESSING' WHERE id=$1`, [bookingId]);
    return refundId;
  }

  /** Refunds one captured payment. Leaves the booking alone, so a duplicate charge can be returned on its own. */
  async initiateForPaymentInTx(c: PoolClient, paymentId: string, reason: string): Promise<string> {
    const existing = await c.query(`SELECT id FROM refunds WHERE payment_id=$1`, [paymentId]);
    if (existing.rows[0]) return existing.rows[0].id; // idempotent
    const r = await c.query(
      `INSERT INTO refunds (payment_id, booking_id, amount, reason)
       SELECT id, booking_id, amount, $2 FROM payments WHERE id=$1 RETURNING id`,
      [paymentId, reason]);
    await c.query(`UPDATE payments SET status='REFUND_PROCESSING' WHERE id=$1`, [paymentId]);
    return r.rows[0].id;
  }

  /** Call AFTER the cancel transaction commits (external call must not sit inside the DB transaction). */
  async dispatchToGateway(refundId: string) {
    const q = await this.pool.query(
      `SELECT r.id, r.amount, p.gateway_payment_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=$1 AND r.gateway_refund_id IS NULL`, [refundId]);
    const r = q.rows[0];
    if (!r) return;
    const out = await this.gw.refund({ gatewayPaymentId: r.gateway_payment_id, amount: Number(r.amount), refundId });
    await this.pool.query(`UPDATE refunds SET gateway_refund_id=$2 WHERE id=$1`, [refundId, out.gatewayRefundId]);
  }

  /** Gateway confirms money returned. Idempotent. */
  async markRefunded(paymentId: string) {
    return withTransaction(this.pool, async (c) => {
      const q = await c.query(`SELECT id, booking_id, amount, status FROM refunds WHERE payment_id=$1 FOR UPDATE`, [paymentId]);
      const r = q.rows[0];
      if (!r) throw new ConflictException('No refund in progress');
      if (r.status === 'REFUNDED') return { idempotent: true };
      await c.query(`UPDATE refunds SET status='REFUNDED' WHERE id=$1`, [r.id]);
      await c.query(`UPDATE payments SET status='REFUNDED' WHERE id=$1`, [paymentId]);
      // A refunded duplicate charge must not change a booking that is still paid and live.
      await c.query(`UPDATE bookings SET payment_status='REFUNDED' WHERE id=$1 AND booking_status='CANCELLED'`, [r.booking_id]);
      await c.query(
        `INSERT INTO ledger_entries (ledger, entry_type, amount, booking_id, reference, idempotency_key)
         VALUES ('REFUND','DEBIT',$1,$2,'refund-completed',$3)`,
        [r.amount, r.booking_id, `refund-${r.id}`]);
      await c.query(
        `INSERT INTO notifications (user_id, kind, title, body)
         SELECT passenger_id,'REFUND','Refund completed','Your refund has been processed.' FROM bookings WHERE id=$1`, [r.booking_id]);
      return { idempotent: false };
    });
  }

  async statusForBooking(passengerId: string, bookingId: string) {
    const q = await this.pool.query(
      `SELECT r.status, r.amount, r.reason, r.created_at FROM refunds r JOIN bookings b ON b.id=r.booking_id
        WHERE r.booking_id=$1 AND b.passenger_id=$2 ORDER BY r.created_at DESC LIMIT 1`, [bookingId, passengerId]);
    return q.rows[0] ?? null;
  }
}
