import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';

const n = (v: unknown) => Number(v ?? 0);
const PAID_LIVE = `b.payment_status='SUCCESS' AND b.booking_status IN ('CONFIRMED','COMPLETED')`;

/**
 * Numbers for the admin dashboard. Money is in paise. Demo data is left out.
 * All figures come from one read-only snapshot, so totals and breakdowns agree.
 * Platform revenue is read from the PLATFORM_REVENUE ledger (the fee at completion), never from booking amounts.
 */
@Injectable()
export class AnalyticsService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  async overview(daysInput?: string) {
    const days = daysInput === undefined ? 30 : Number(daysInput);
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new BadRequestException('days must be a whole number from 1 to 365');
    const since = new Date(Date.now() - days * 864e5);
    const seriesSince = new Date(Date.now() - Math.min(days, 90) * 864e5);

    const c = await this.pool.connect();
    try {
      await c.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const q = async (sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows;

      const [users] = await q(
        `SELECT count(*) FILTER (WHERE NOT is_demo)::int AS total, count(*) FILTER (WHERE NOT is_demo AND created_at >= $1)::int AS new_in_window FROM users`, [since]);
      const [publishers] = await q(
        `SELECT count(DISTINCT ur.user_id)::int AS n FROM user_roles ur JOIN users u ON u.id=ur.user_id
          WHERE NOT u.is_demo AND ur.status='VERIFIED' AND ur.role IN ('CARPOOL_PUBLISHER','TAXI_DRIVER','BIKE_PUBLISHER','BUS_OPERATOR')`);
      const [active] = await q(
        `SELECT count(*)::int AS n FROM (
           SELECT b.passenger_id AS uid FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE NOT l.is_demo AND b.created_at >= $1
           UNION
           SELECT COALESCE(l.publisher_id, bo.owner_user_id) FROM listings l LEFT JOIN bus_operators bo ON bo.id=l.operator_id
            WHERE NOT l.is_demo AND l.created_at >= $1) a WHERE uid IS NOT NULL`, [since]);

      const byCategory = await q(
        `SELECT b.category, count(*)::int AS bookings,
                count(*) FILTER (WHERE b.booking_status='COMPLETED')::int AS completed,
                count(*) FILTER (WHERE b.booking_status='CANCELLED')::int AS cancelled,
                COALESCE(sum(b.base_amount) FILTER (WHERE ${PAID_LIVE}),0)::bigint AS gross
           FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE NOT l.is_demo AND b.created_at >= $1 GROUP BY b.category ORDER BY b.category`, [since]);
      const revenue = await q(
        `SELECT b.category, COALESCE(sum(le.amount),0)::bigint AS revenue
           FROM ledger_entries le JOIN bookings b ON b.id=le.booking_id JOIN listings l ON l.id=b.listing_id
          WHERE le.ledger='PLATFORM_REVENUE' AND le.entry_type='CREDIT' AND NOT l.is_demo AND le.created_at >= $1 GROUP BY b.category`, [since]);
      const [journeys] = await q(`SELECT count(*)::int AS n FROM listings WHERE NOT is_demo AND trip_status='COMPLETED' AND departs_at >= $1`, [since]);

      const refunds = await q(
        `SELECT r.status, count(*)::int AS n, COALESCE(sum(r.amount),0)::bigint AS amount
           FROM refunds r JOIN bookings b ON b.id=r.booking_id JOIN listings l ON l.id=b.listing_id WHERE NOT l.is_demo AND r.created_at >= $1 GROUP BY r.status`, [since]);

      const grants = await q(
        `SELECT g.status, count(*)::int AS n, COALESCE(sum(g.amount),0)::bigint AS amount FROM cashback_grants g JOIN users u ON u.id=g.user_id WHERE NOT u.is_demo GROUP BY g.status`);
      const [redeemed] = await q(
        `SELECT COALESCE(sum(b.cashback_applied),0)::bigint AS amount FROM bookings b JOIN listings l ON l.id=b.listing_id
          WHERE NOT l.is_demo AND b.booking_status IN ('CONFIRMED','COMPLETED') AND b.created_at >= $1`, [since]);
      const [wallet] = await q(
        `SELECT COALESCE(sum(amount) FILTER (WHERE entry_type='CREDIT'),0)::bigint AS credits, COALESCE(sum(amount) FILTER (WHERE entry_type='DEBIT'),0)::bigint AS debits
           FROM ledger_entries WHERE ledger='WALLET'`);

      const settlements = await q(
        `SELECT s.status, count(*)::int AS n, COALESCE(sum(s.net),0)::bigint AS net
           FROM settlements s JOIN bookings b ON b.id=s.booking_id JOIN listings l ON l.id=b.listing_id WHERE NOT l.is_demo GROUP BY s.status`);

      const series = await q(
        `SELECT to_char(d.day,'YYYY-MM-DD') AS day, COALESCE(x.bookings,0)::int AS bookings, COALESCE(x.gross,0)::bigint AS gross
           FROM generate_series(date_trunc('day', $1::timestamptz), date_trunc('day', now()), interval '1 day') AS d(day)
           LEFT JOIN (SELECT date_trunc('day', b.created_at) AS day, count(*)::int AS bookings,
                             sum(b.base_amount) FILTER (WHERE ${PAID_LIVE})::bigint AS gross
                        FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE NOT l.is_demo AND b.created_at >= $1 GROUP BY 1) x ON x.day = d.day
          ORDER BY d.day`, [seriesSince]);
      await c.query('COMMIT');

      const revByCat = new Map(revenue.map((r) => [r.category, n(r.revenue)]));
      const categories = byCategory.map((r) => ({
        category: r.category, bookings: r.bookings, completed: r.completed, cancelled: r.cancelled, gross: n(r.gross), platformRevenue: revByCat.get(r.category) ?? 0,
      }));
      for (const [cat, rev] of revByCat) if (!categories.some((x) => x.category === cat)) categories.push({ category: cat, bookings: 0, completed: 0, cancelled: 0, gross: 0, platformRevenue: rev });
      const sum = (k: 'bookings' | 'completed' | 'cancelled' | 'gross' | 'platformRevenue') => categories.reduce((a, x) => a + x[k], 0);
      const grant = (s: string) => grants.find((g) => g.status === s);

      return {
        windowDays: days, generatedAt: new Date().toISOString(), currency: 'INR', unit: 'paise',
        users: { total: users.total, newInWindow: users.new_in_window, verifiedPublishers: publishers.n, activeInWindow: active.n },
        bookings: {
          total: sum('bookings'), completed: sum('completed'), cancelled: sum('cancelled'), completedJourneys: journeys.n,
          grossBookingValue: sum('gross'), platformRevenue: sum('platformRevenue'), byCategory: categories,
        },
        refunds: refunds.map((r) => ({ status: r.status, count: r.n, amount: n(r.amount) })),
        cashback: {
          earned: { count: grant('EARNED')?.n ?? 0, amount: n(grant('EARNED')?.amount) },
          used: { count: grant('USED')?.n ?? 0, amount: n(grant('USED')?.amount) },
          pending: { count: grant('PENDING_COMPLETION')?.n ?? 0, amount: n(grant('PENDING_COMPLETION')?.amount) },
          reversed: { count: grant('REVERSED')?.n ?? 0, amount: n(grant('REVERSED')?.amount) },
          redeemedInWindow: n(redeemed.amount),
          walletLedger: { credits: n(wallet.credits), debits: n(wallet.debits), net: n(wallet.credits) - n(wallet.debits) },
        },
        settlements: settlements.map((s) => ({ status: s.status, count: s.n, net: n(s.net) })),
        dailyBookings: series.map((s) => ({ day: s.day, bookings: s.bookings, gross: n(s.gross) })),
        definitions: {
          activeInWindow: 'Distinct people who made a booking or published a listing in the window. There is no login tracking yet, so this is not a true daily or monthly active count.',
          grossBookingValue: 'Ticket amounts (before fees, taxes and cashback) of bookings that are paid and not cancelled.',
          platformRevenue: 'Platform fees recorded when journeys were completed in the window. Cashback is a separate expense.',
          cashback: 'Earned, used, pending and reversed are all-time. Redeemed is cashback applied to live bookings made in the window.',
          settlements: 'All-time, by status.',
        },
      };
    } catch (e) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }
}
