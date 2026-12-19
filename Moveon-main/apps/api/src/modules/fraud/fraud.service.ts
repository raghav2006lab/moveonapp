import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { requireUuid } from '../../common/uuid';

// Tune these with real data. They are starting points, not facts.
export const LIMITS = { repeatedPair30d: 6, paymentFailures24h: 8, bulkListings24h: 10, personalCompleted30d: 40 };
const STATUSES = ['OPEN', 'DISMISSED', 'CONFIRMED'];
const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'];
const COLS = `(user_id, booking_id, rule, severity, details)`;
const OWNER = `COALESCE(l.publisher_id, bo.owner_user_id)`;

/**
 * Rule-based signals only. A flag is a reason for a person to look, never proof. Nothing here blocks, bans or
 * refunds anyone. Staff review each flag and may temporarily pause publishing for an account (admin only).
 */
@Injectable()
export class FraudService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Fraud');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(@Inject(PG_POOL) private pool: Pool) {}

  /** The timer starts only when FRAUD_SCAN=on. FRAUD_SCAN_INTERVAL_MIN defaults to 60, minimum 10. */
  onModuleInit() {
    if (process.env.FRAUD_SCAN !== 'on') return;
    const min = Math.max(10, Number(process.env.FRAUD_SCAN_INTERVAL_MIN ?? 60) || 60);
    this.timer = setInterval(() => { this.scan().catch((e) => this.log.error(`scan failed: ${e?.message ?? e}`)); }, min * 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async scan(): Promise<Record<string, number>> {
    if (this.running) return {};
    this.running = true;
    try {
      const q = (sql: string, params: unknown[] = []) => this.pool.query(sql, params).then((r) => r.rowCount ?? 0);
      const out: Record<string, number> = {};

      // Several accounts on one device. Families share phones, so this is only MEDIUM.
      out.SHARED_DEVICE = await q(
        `INSERT INTO fraud_flags ${COLS}
         SELECT u.id, NULL, 'SHARED_DEVICE', 'MEDIUM', jsonb_build_object('accountsOnDevice', d.n)
           FROM users u JOIN (SELECT device_fingerprint, count(*)::int AS n FROM users WHERE device_fingerprint IS NOT NULL
                               GROUP BY device_fingerprint HAVING count(*) > 1) d ON d.device_fingerprint = u.device_fingerprint
         ON CONFLICT DO NOTHING`);

      // Booking your own trip (matters for cashback).
      out.SELF_BOOKING = await q(
        `INSERT INTO fraud_flags ${COLS}
         SELECT b.passenger_id, b.id, 'SELF_BOOKING', 'HIGH', jsonb_build_object('category', b.category)
           FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN bus_operators bo ON bo.id=l.operator_id
          WHERE b.passenger_id = ${OWNER} AND b.created_at > now() - interval '30 days'
         ON CONFLICT DO NOTHING`);

      // Passenger and driver sign in from the same device.
      out.LINKED_ACCOUNTS_BOOKING = await q(
        `INSERT INTO fraud_flags ${COLS}
         SELECT b.passenger_id, b.id, 'LINKED_ACCOUNTS_BOOKING', 'HIGH', jsonb_build_object('category', b.category)
           FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN bus_operators bo ON bo.id=l.operator_id
                JOIN users pu ON pu.id=b.passenger_id JOIN users ou ON ou.id=${OWNER}
          WHERE pu.device_fingerprint IS NOT NULL AND pu.device_fingerprint = ou.device_fingerprint AND pu.id <> ou.id
            AND b.created_at > now() - interval '30 days'
         ON CONFLICT DO NOTHING`);

      // The same two people completing many trips together. Office commutes are left out because they repeat by design.
      out.REPEATED_PAIR = await q(
        `INSERT INTO fraud_flags ${COLS}
         SELECT p.passenger_id, NULL, 'REPEATED_PAIR', 'MEDIUM', jsonb_build_object('completedTogether', p.n, 'days', 30)
           FROM (SELECT b.passenger_id, ${OWNER} AS owner_id, count(*)::int AS n
                   FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN bus_operators bo ON bo.id=l.operator_id
                  WHERE b.booking_status='COMPLETED' AND b.category <> 'OFFICE_COMMUTE' AND b.completed_at > now() - interval '30 days'
                  GROUP BY b.passenger_id, ${OWNER} HAVING count(*) >= $1) p
         ON CONFLICT DO NOTHING`, [LIMITS.repeatedPair30d]);

      // Many failed payments. Abandoned checkouts also count as failed, so only LOW.
      out.PAYMENT_FAILURES = await q(
        `INSERT INTO fraud_flags ${COLS}
         SELECT b.passenger_id, NULL, 'PAYMENT_FAILURES', 'LOW', jsonb_build_object('failures', count(*)::int, 'hours', 24)
           FROM payments p JOIN bookings b ON b.id=p.booking_id
          WHERE p.status='FAILED' AND p.created_at > now() - interval '24 hours'
          GROUP BY b.passenger_id HAVING count(*) >= $1
         ON CONFLICT DO NOTHING`, [LIMITS.paymentFailures24h]);

      // Personal car or bike pool used like a taxi service.
      out.BULK_PUBLISHING = await q(
        `INSERT INTO fraud_flags ${COLS}
         SELECT l.publisher_id, NULL, 'BULK_PUBLISHING', 'MEDIUM', jsonb_build_object('listings24h', count(*)::int)
           FROM listings l
          WHERE l.publisher_id IS NOT NULL AND l.category IN ('CAR_POOL','BIKE_POOL') AND l.created_at > now() - interval '24 hours'
          GROUP BY l.publisher_id HAVING count(*) >= $1
         ON CONFLICT DO NOTHING`, [LIMITS.bulkListings24h]);

      out.POSSIBLE_COMMERCIAL_USE = await q(
        `INSERT INTO fraud_flags ${COLS}
         SELECT l.publisher_id, NULL, 'POSSIBLE_COMMERCIAL_USE', 'MEDIUM', jsonb_build_object('completedBookings30d', count(*)::int)
           FROM bookings b JOIN listings l ON l.id=b.listing_id
          WHERE l.publisher_id IS NOT NULL AND l.category IN ('CAR_POOL','BIKE_POOL') AND b.booking_status='COMPLETED'
            AND b.completed_at > now() - interval '30 days'
          GROUP BY l.publisher_id HAVING count(*) >= $1
         ON CONFLICT DO NOTHING`, [LIMITS.personalCompleted30d]);

      const created = Object.values(out).reduce((a, b) => a + b, 0);
      if (created) this.log.log(`scan raised ${created} new flag(s)`);
      return out;
    } finally {
      this.running = false;
    }
  }

  async list(status = 'OPEN', severity?: string) {
    if (!STATUSES.includes(status)) throw new BadRequestException('Unknown status');
    if (severity !== undefined && !SEVERITIES.includes(severity)) throw new BadRequestException('Unknown severity');
    const { rows } = await this.pool.query(
      `SELECT f.id, f.user_id AS "userId", f.booking_id AS "bookingId", f.rule, f.severity, f.details, f.status, f.review_note AS "reviewNote", f.created_at AS "createdAt",
              u.restricted_until AS "restrictedUntil"
         FROM fraud_flags f JOIN users u ON u.id=f.user_id
        WHERE f.status=$1 AND ($2::text IS NULL OR f.severity=$2)
        ORDER BY CASE f.severity WHEN 'HIGH' THEN 0 WHEN 'MEDIUM' THEN 1 ELSE 2 END, f.created_at DESC LIMIT 100`, [status, severity ?? null]);
    return rows;
  }

  async review(staffId: string, id: string, b: { decision?: string; note?: string }) {
    requireUuid(id, 'Flag');
    if (!['DISMISSED', 'CONFIRMED'].includes(b?.decision as string)) throw new BadRequestException('decision must be DISMISSED or CONFIRMED');
    const note = typeof b.note === 'string' ? b.note.trim() : '';
    if (note.length < 5 || note.length > 1000) throw new BadRequestException('Add a short note (5-1000 characters)');
    return withTransaction(this.pool, async (c) => {
      const r = await c.query(
        `UPDATE fraud_flags SET status=$2, review_note=$3, reviewed_by=$4, reviewed_at=now()
          WHERE id=$1 AND status='OPEN' AND user_id <> $4 RETURNING id`, [id, b.decision, note, staffId]);
      if (!r.rows[0]) throw new ConflictException('This flag is already reviewed, or it is about you');
      await c.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id, after) VALUES ($1,'FRAUD_FLAG_REVIEWED','fraud_flag',$2,$3)`,
        [staffId, id, JSON.stringify({ decision: b.decision })]);
      return { status: b.decision };
    });
  }

  /** Temporary pause on publishing (the database blocks new listings while it lasts). Admin only, 1-14 days. */
  async restrict(adminId: string, userId: string, b: { days?: number; reason?: string }) {
    requireUuid(userId, 'User');
    if (userId === adminId) throw new ForbiddenException('You cannot restrict yourself');
    if (!Number.isInteger(b?.days) || b.days! < 1 || b.days! > 14) throw new BadRequestException('days must be a whole number from 1 to 14');
    const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
    if (reason.length < 10 || reason.length > 500) throw new BadRequestException('Give a reason (10-500 characters)');
    return withTransaction(this.pool, async (c) => {
      const adm = await c.query(`SELECT 1 FROM user_roles WHERE user_id=$1 AND role='ADMIN' AND status='VERIFIED'`, [userId]);
      if (adm.rowCount) throw new ForbiddenException('Admin accounts cannot be restricted here');
      const r = await c.query(
        `UPDATE users SET restricted_until = now() + ($2 || ' days')::interval, restriction_reason=$3 WHERE id=$1 RETURNING restricted_until`,
        [userId, String(b.days), reason]);
      if (!r.rows[0]) throw new NotFoundException('User not found');
      await c.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'SAFETY','Publishing is paused','Publishing is paused for a short time while we review your account. Contact support if you think this is a mistake.')`, [userId]);
      await c.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id, after) VALUES ($1,'USER_RESTRICTED','user',$2,$3)`,
        [adminId, userId, JSON.stringify({ days: b.days, reason })]);
      return { restrictedUntil: r.rows[0].restricted_until };
    });
  }

  async unrestrict(adminId: string, userId: string) {
    requireUuid(userId, 'User');
    return withTransaction(this.pool, async (c) => {
      const r = await c.query(`UPDATE users SET restricted_until=NULL, restriction_reason=NULL WHERE id=$1 RETURNING id`, [userId]);
      if (!r.rows[0]) throw new NotFoundException('User not found');
      await c.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id) VALUES ($1,'USER_UNRESTRICTED','user',$2)`, [adminId, userId]);
      return { restrictedUntil: null };
    });
  }
}
