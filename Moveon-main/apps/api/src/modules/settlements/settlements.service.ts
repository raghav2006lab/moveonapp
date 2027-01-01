import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';

const HOLD_HOURS = Number(process.env.SETTLEMENT_HOLD_HOURS ?? 24);
const HELD = `EXISTS (SELECT 1 FROM disputes d WHERE d.booking_id=s.booking_id
  AND (d.status IN ('OPEN','IN_REVIEW') OR d.outcome='MANUAL_FINANCE_REVIEW'))`;
const OWNED = `(s.payee_user_id = $1 OR s.operator_id IN (SELECT id FROM bus_operators WHERE owner_user_id = $1))`;

@Injectable()
export class SettlementsService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  /** Publisher / operator earnings dashboard. Every number is derived from completed bookings only. */
  async summary(userId: string) {
    const t = await this.pool.query(
      `SELECT COALESCE(SUM(s.gross),0)::bigint gross, COALESCE(SUM(s.platform_fee),0)::bigint fees, COALESCE(SUM(s.gross-s.platform_fee),0)::bigint net,
              COALESCE(SUM(s.net) FILTER (WHERE s.status='PENDING'),0)::bigint pending,
              COALESCE(SUM(s.net) FILTER (WHERE s.status='AVAILABLE'),0)::bigint available,
              COALESCE(SUM(s.net) FILTER (WHERE s.status='PAID'),0)::bigint paid,
              count(*)::int completed_bookings
         FROM settlements s WHERE ${OWNED}`, [userId]);
    const m = await this.pool.query(
      `SELECT to_char(date_trunc('month', b.completed_at AT TIME ZONE 'Asia/Kolkata'),'YYYY-MM') AS month,
              SUM(s.gross)::bigint gross, SUM(s.platform_fee)::bigint fees, SUM(s.gross-s.platform_fee)::bigint net, count(*)::int bookings
         FROM settlements s JOIN bookings b ON b.id=s.booking_id
        WHERE ${OWNED} AND b.completed_at > now() - interval '12 months'
        GROUP BY 1 ORDER BY 1`, [userId]);
    const r = t.rows[0];
    return {
      totals: { gross: +r.gross, platformFees: +r.fees, netEarnings: +r.net, completedBookings: r.completed_bookings },
      settlement: { pending: +r.pending, availablePayout: +r.available, paid: +r.paid },
      holdHours: HOLD_HOURS,
      monthly: m.rows.map((x) => ({ month: x.month, gross: +x.gross, platformFees: +x.fees, net: +x.net, bookings: x.bookings })),
    };
  }

  async list(userId: string, status?: string) {
    const args: unknown[] = [userId]; let f = '';
    if (status) { args.push(status); f = `AND s.status = $2::settlement_status`; }
    const { rows } = await this.pool.query(
      `SELECT s.id, s.booking_id, s.cash_received,s.carried_in,s.carried_out,s.gross, s.platform_fee, s.net, s.status, s.available_at, s.paid_at, p.reference
         FROM settlements s LEFT JOIN payouts p ON p.id=s.payout_id
        WHERE ${OWNED} ${f} ORDER BY s.id DESC LIMIT 100`, args);
    return rows.map((r) => ({ id: r.id, bookingId: r.booking_id, cashReceived:+r.cash_received, carriedIn:+r.carried_in, carriedOut:+r.carried_out,gross: +r.gross, platformFee: +r.platform_fee, net: +r.net, status: r.status, availableAt: r.available_at, paidAt: r.paid_at, payoutReference: r.reference }));
  }

  async queue() {
    const result = await this.pool.query(
      `SELECT s.id,s.booking_id AS "bookingId",coalesce(s.payee_user_id,s.operator_id) AS payee,
        s.net,s.status,${HELD} AS held,b.completed_at AS "completedAt"
        FROM settlements s JOIN bookings b ON b.id=s.booking_id
        WHERE s.status IN ('PENDING','AVAILABLE') AND b.booking_status='COMPLETED' AND b.payment_status='SUCCESS'
        ORDER BY held, s.status='AVAILABLE' DESC,b.completed_at LIMIT 100`);
    return result.rows;
  }

  /** Serialize payout decisions with dispute inserts and transitions. */

  async releaseDue(): Promise<number> {
    return withTransaction(this.pool, async (c) => {
      await c.query('LOCK TABLE disputes IN SHARE MODE');
      const r = await c.query(
        `UPDATE settlements s SET status='AVAILABLE', available_at=now()
           FROM bookings b
          WHERE b.id=s.booking_id AND s.status='PENDING' AND NOT ${HELD}
            AND b.booking_status='COMPLETED' AND b.payment_status='SUCCESS' AND b.completed_at < now() - ($1 || ' hours')::interval
          RETURNING s.booking_id`, [String(HOLD_HOURS)]);
      if (r.rowCount) await c.query(`UPDATE bookings SET settlement_status='AVAILABLE' WHERE id = ANY($1)`, [r.rows.map((x) => x.booking_id)]);
      return r.rowCount ?? 0;
    });
  }

  /** Admin records a payout for AVAILABLE settlements of ONE payee. `reference` is unique => no duplicate payout. */
  async markPaid(adminId: string, settlementIds: string[], reference: string) {
    reference = typeof reference === 'string' ? reference.trim() : '';
    if (!Array.isArray(settlementIds) || !settlementIds.length || !reference) throw new BadRequestException('settlementIds and reference are required');
    return withTransaction(this.pool, async (c) => {
      await c.query('LOCK TABLE disputes IN SHARE MODE');
      const q = await c.query(
        `SELECT s.id,s.booking_id,s.payee_user_id,s.operator_id,s.net
         FROM settlements s JOIN bookings b ON b.id=s.booking_id
         WHERE s.id=ANY($1) AND s.withdrawal_id IS NULL AND s.status='AVAILABLE' AND NOT ${HELD}
           AND b.booking_status='COMPLETED' AND b.payment_status='SUCCESS'
         ORDER BY s.id FOR UPDATE OF s,b`, [settlementIds]);
      if (q.rowCount !== settlementIds.length) throw new BadRequestException('Settlements must be available and free of disputes or finance holds');
      const keys = new Set(q.rows.map((r) => r.payee_user_id ?? `op:${r.operator_id}`));
      if (keys.size !== 1) throw new BadRequestException('A payout must be for a single payee');
      const first = q.rows[0];
      const amount = q.rows.reduce((a, r) => a + Number(r.net), 0);
      if (amount <= 0) throw new BadRequestException('Nothing to pay');

      const p = await c.query(
        `INSERT INTO payouts (payee_user_id, operator_id, amount, reference, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [first.payee_user_id, first.operator_id, amount, reference, adminId]);
      const payoutId: string = p.rows[0].id;
      await c.query(`UPDATE settlements SET status='PAID', paid_at=now(), payout_id=$2 WHERE id = ANY($1)`, [settlementIds, payoutId]);
      await c.query(`UPDATE bookings SET settlement_status='PAID' WHERE id = ANY($1)`, [q.rows.map((r) => r.booking_id)]);
      await c.query(
        `INSERT INTO ledger_entries (ledger, entry_type, amount, user_id, reference, idempotency_key)
         VALUES ($1,'DEBIT',$2,$3,'payout',$4)`,
        [first.operator_id ? 'OPERATOR_EARNINGS' : 'PUBLISHER_EARNINGS', amount, first.payee_user_id, `payout-${payoutId}`]);
      await c.query(
        `INSERT INTO audit_logs (actor_id, action, entity, entity_id, after) VALUES ($1,'PAYOUT_RECORDED','payout',$2,$3)`,
        [adminId, payoutId, JSON.stringify({ settlementIds, amount, reference })]);
      return { payoutId, amount };
    });
  }
}
