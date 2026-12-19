import { Inject, Injectable } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../db/db.module';

const BALANCE_SQL = `SELECT COALESCE(SUM(CASE entry_type WHEN 'CREDIT' THEN amount ELSE -amount END),0)::bigint AS bal
                 FROM ledger_entries WHERE ledger='WALLET' AND user_id=$1`;

@Injectable()
export class WalletService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  async balance(userId: string): Promise<number> {
    const { rows } = await this.pool.query(BALANCE_SQL, [userId]);
    return Number(rows[0].bal);
  }

  async transactions(userId: string, limit = 50) {
    const { rows } = await this.pool.query(
      `SELECT id, entry_type, amount, reference, booking_id, created_at FROM ledger_entries
        WHERE ledger='WALLET' AND user_id=$1 ORDER BY id DESC LIMIT $2`, [userId, Math.min(limit, 200)]);
    return rows.map((r) => ({ id: r.id, type: r.entry_type, amount: Number(r.amount), reference: r.reference, bookingId: r.booking_id, at: r.created_at }));
  }

  async summary(userId: string) {
    const balance = await this.balance(userId);
    const g = await this.pool.query(
      `SELECT status, amount, earned_at, expires_at FROM cashback_grants WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1`, [userId]);
    // Pending = a paid booking exists whose journey is not yet completed/verified and no grant exists yet.
    const pend = await this.pool.query(
      `SELECT 1 FROM bookings WHERE passenger_id=$1 AND payment_status='SUCCESS' AND booking_status='CONFIRMED' LIMIT 1`, [userId]);
    const grant = g.rows[0];
    return {
      available: balance,
      welcomeCashback: grant ? { status: grant.status, amount: Number(grant.amount), earnedAt: grant.earned_at, expiresAt: grant.expires_at }
                             : { status: pend.rowCount ? 'PENDING_COMPLETION' : 'ELIGIBLE' },
    };
  }

  /**
   * Reserve wallet funds for a booking INSIDE the caller's transaction.
   * Locks the user row so two concurrent checkouts cannot spend the same balance.
   * `cap` limits how much can be applied. Returns amount applied (paise).
   */
  async reserveInTx(c: PoolClient, userId: string, cap: number, bookingId: string): Promise<number> {
    if (cap <= 0) return 0;
    await c.query(`SELECT 1 FROM users WHERE id=$1 FOR UPDATE`, [userId]);
    const { rows } = await c.query(BALANCE_SQL, [userId]);
    const apply = Math.min(Number(rows[0].bal), cap);
    if (apply <= 0) return 0;
    await c.query(
      `INSERT INTO ledger_entries (ledger, entry_type, amount, user_id, booking_id, reference, idempotency_key)
       VALUES ('WALLET','DEBIT',$1,$2,$3,'cashback-applied',$4)`, [apply, userId, bookingId, `wallet-redeem-${bookingId}`]);
    return apply;
  }

  /** Give reserved cashback back when a booking is cancelled/expired. Idempotent. */
  async restoreInTx(c: PoolClient, bookingId: string): Promise<void> {
    const { rows } = await c.query(`SELECT passenger_id, cashback_applied FROM bookings WHERE id=$1`, [bookingId]);
    const b = rows[0];
    if (!b || Number(b.cashback_applied) <= 0) return;
    await c.query(
      `INSERT INTO ledger_entries (ledger, entry_type, amount, user_id, booking_id, reference, idempotency_key)
       VALUES ('WALLET','CREDIT',$1,$2,$3,'cashback-restored',$4) ON CONFLICT (idempotency_key) DO NOTHING`,
      [b.cashback_applied, b.passenger_id, bookingId, `wallet-restore-${bookingId}`]);
  }
}
