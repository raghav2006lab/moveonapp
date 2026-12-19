import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { requireUuid } from '../../common/uuid';
import { BookingsService } from '../bookings/bookings.service';

export const DISPUTE_KINDS = ['NO_SHOW', 'OVERCHARGED', 'SERVICE_ISSUE', 'PAYMENT_ISSUE', 'CANCELLATION', 'OTHER'];
export const OUTCOMES = ['REFUND_FULL', 'NO_REFUND', 'MANUAL_FINANCE_REVIEW'];
const MAX_OPEN_PER_USER = 5;
const OPEN_WINDOW_DAYS = 30;
const MAX_MESSAGES_PER_MINUTE = 10;

/**
 * Rules:
 *  - Only the passenger or the trip owner of a booking can open a dispute, within 30 days of departure.
 *  - Both sides see the dispute and the messages meant for them. Staff notes stay private unless marked visible.
 *  - Staff can never handle a dispute they are part of.
 *  - Refunds are automatic only for bookings that are not completed. After completion the money side goes to
 *    MANUAL_FINANCE_REVIEW, because the driver may already be owed earnings.
 */
@Injectable()
export class DisputesService {
  constructor(@Inject(PG_POOL) private pool: Pool, private bookings: BookingsService) {}

  // ------------------------------------------------------------------ users

  async open(userId: string, b: { bookingId?: string; kind?: string; details?: string }) {
    requireUuid(b?.bookingId, 'Booking');
    if (!DISPUTE_KINDS.includes(b.kind as string)) throw new BadRequestException('Unknown dispute type');
    const details = typeof b.details === 'string' ? b.details.trim() : '';
    if (details.length < 10 || details.length > 2000) throw new BadRequestException('Please describe the problem (10-2000 characters)');

    const q = await this.pool.query(
      `SELECT b.passenger_id, b.booking_status, l.departs_at, COALESCE(l.publisher_id, bo.owner_user_id) AS owner_id,
              (l.departs_at > now() - ($2 || ' days')::interval) AS in_window
         FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN bus_operators bo ON bo.id=l.operator_id WHERE b.id=$1`,
      [b.bookingId, String(OPEN_WINDOW_DAYS)]);
    const r = q.rows[0];
    if (!r || (r.passenger_id !== userId && r.owner_id !== userId)) throw new NotFoundException('Booking not found');
    if (!['CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(r.booking_status)) throw new ConflictException('This booking cannot be disputed');
    if (!r.in_window) throw new ConflictException(`Disputes must be opened within ${OPEN_WINDOW_DAYS} days of the journey`);
    const open = await this.pool.query(`SELECT count(*)::int AS n FROM disputes WHERE opened_by=$1 AND status IN ('OPEN','IN_REVIEW')`, [userId]);
    if (open.rows[0].n >= MAX_OPEN_PER_USER) throw new ConflictException('You already have several open disputes. Please wait for them to be reviewed.');

    const against = r.passenger_id === userId ? r.owner_id : r.passenger_id;
    try {
      const ins = await this.pool.query(
        `INSERT INTO disputes (booking_id, opened_by, against_user, kind, details) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [b.bookingId, userId, against, b.kind, details]);
      await this.pool.query(
        `INSERT INTO notifications (user_id, kind, title, body)
         SELECT ur.user_id,'DISPUTE','New dispute','A dispute is waiting for review' FROM user_roles ur WHERE ur.role='SUPPORT' AND ur.status='VERIFIED'`);
      await this.pool.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'DISPUTE','A dispute was opened on your booking','Our team will review it. You can add your side in the app.')`, [against]);
      return { disputeId: ins.rows[0].id, status: 'OPEN' };
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('You already have an open dispute for this booking');
      throw e;
    }
  }

  async mine(userId: string) {
    const { rows } = await this.pool.query(
      `SELECT id, booking_id AS "bookingId", kind, status, outcome, created_at AS "createdAt", resolved_at AS "resolvedAt", (opened_by=$1) AS "openedByMe"
         FROM disputes WHERE opened_by=$1 OR against_user=$1 ORDER BY created_at DESC LIMIT 50`, [userId]);
    return rows;
  }

  private async partyDispute(userId: string, id: string) {
    requireUuid(id, 'Dispute');
    const q = await this.pool.query(`SELECT * FROM disputes WHERE id=$1 AND (opened_by=$2 OR against_user=$2)`, [id, userId]);
    if (!q.rows[0]) throw new NotFoundException('Dispute not found');
    return q.rows[0];
  }

  async get(userId: string, id: string) {
    const d = await this.partyDispute(userId, id);
    const ev = await this.pool.query(
      `SELECT e.id, e.kind, e.body, e.created_at AS "createdAt",
              CASE WHEN e.actor_id=$2 THEN 'YOU' WHEN e.kind IN ('NOTE','DECISION') THEN 'MOVEON_SUPPORT' ELSE 'OTHER_PARTY' END AS "from"
         FROM dispute_events e WHERE e.dispute_id=$1 AND e.visible_to_users ORDER BY e.id`, [id, userId]);
    return {
      id: d.id, bookingId: d.booking_id, kind: d.kind, details: d.details, status: d.status, outcome: d.outcome,
      resolutionNote: d.status === 'RESOLVED' || d.status === 'REJECTED' ? d.resolution_note : null,
      openedByMe: d.opened_by === userId, createdAt: d.created_at, resolvedAt: d.resolved_at, events: ev.rows,
    };
  }

  async message(userId: string, id: string, text: unknown) {
    const d = await this.partyDispute(userId, id);
    const body = typeof text === 'string' ? text.trim() : '';
    if (body.length < 1 || body.length > 1000) throw new BadRequestException('Message must be 1-1000 characters');
    if (!['OPEN', 'IN_REVIEW'].includes(d.status)) throw new ConflictException('This dispute is closed');
    const n = await this.pool.query(`SELECT count(*)::int AS n FROM dispute_events WHERE actor_id=$1 AND created_at > now() - interval '1 minute'`, [userId]);
    if (n.rows[0].n >= MAX_MESSAGES_PER_MINUTE) throw new HttpException('You are sending messages too fast', HttpStatus.TOO_MANY_REQUESTS);
    await this.pool.query(`INSERT INTO dispute_events (dispute_id, actor_id, kind, body) VALUES ($1,$2,'MESSAGE',$3)`, [id, userId, body]);
    if (d.assigned_to)
      await this.pool.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'DISPUTE','New message on a dispute','A customer added a message')`, [d.assigned_to]);
    return { sent: true };
  }

  // ------------------------------------------------------------------ staff

  async queue(staffId: string) {
    const { rows } = await this.pool.query(
      `SELECT id, booking_id AS "bookingId", kind, status, created_at AS "createdAt", (assigned_to=$1) AS "assignedToMe"
         FROM disputes WHERE status IN ('OPEN','IN_REVIEW') AND opened_by<>$1 AND against_user<>$1 AND (assigned_to IS NULL OR assigned_to=$1)
        ORDER BY created_at ASC LIMIT 100`, [staffId]);
    return rows;
  }

  private async staffDispute(staffId: string, id: string) {
    requireUuid(id, 'Dispute');
    const q = await this.pool.query(`SELECT * FROM disputes WHERE id=$1`, [id]);
    const d = q.rows[0];
    if (!d || d.opened_by === staffId || d.against_user === staffId) throw new NotFoundException('Dispute not found');
    return d;
  }

  async claim(staffId: string, id: string) {
    requireUuid(id, 'Dispute');
    return withTransaction(this.pool, async (c) => {
      const r = await c.query(
        `UPDATE disputes SET assigned_to=$2, status='IN_REVIEW', updated_at=now()
          WHERE id=$1 AND status IN ('OPEN','IN_REVIEW') AND assigned_to IS NULL AND opened_by<>$2 AND against_user<>$2
        RETURNING opened_by, against_user`, [id, staffId]);
      if (!r.rows[0]) throw new ConflictException('This dispute was already claimed, is closed, or involves you');
      for (const u of [r.rows[0].opened_by, r.rows[0].against_user])
        await c.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'DISPUTE','Your dispute is being reviewed','A support agent has picked it up')`, [u]);
      await c.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id) VALUES ($1,'DISPUTE_CLAIMED','dispute',$2)`, [staffId, id]);
      return { claimed: true };
    });
  }

  async detail(staffId: string, id: string) {
    const d = await this.staffDispute(staffId, id);
    const b = await this.pool.query(
      `SELECT b.category, b.booking_status, b.payment_status, b.base_amount, b.payable, b.seats_count, b.pickup_verified_at IS NOT NULL AS pickup_verified,
              l.origin_name, l.dest_name, l.departs_at, COALESCE(pu.full_name,'Passenger') AS passenger_name, COALESCE(ou.full_name,'Owner') AS owner_name
         FROM bookings b JOIN listings l ON l.id=b.listing_id JOIN users pu ON pu.id=b.passenger_id
         LEFT JOIN bus_operators bo ON bo.id=l.operator_id LEFT JOIN users ou ON ou.id=COALESCE(l.publisher_id, bo.owner_user_id)
        WHERE b.id=$1`, [d.booking_id]);
    const ev = await this.pool.query(`SELECT id, actor_id AS "actorId", kind, body, visible_to_users AS "visibleToUsers", created_at AS "createdAt" FROM dispute_events WHERE dispute_id=$1 ORDER BY id`, [id]);
    return { dispute: { id: d.id, kind: d.kind, details: d.details, status: d.status, outcome: d.outcome, openedBy: d.opened_by, assignedTo: d.assigned_to, createdAt: d.created_at }, booking: b.rows[0] ?? null, events: ev.rows };
  }

  async note(staffId: string, id: string, b: { body?: string; visibleToUsers?: boolean }) {
    const d = await this.staffDispute(staffId, id);
    if (d.assigned_to !== staffId) throw new ForbiddenException('Claim this dispute first');
    if (!['OPEN', 'IN_REVIEW'].includes(d.status)) throw new ConflictException('This dispute is closed');
    const body = typeof b?.body === 'string' ? b.body.trim() : '';
    if (body.length < 1 || body.length > 1000) throw new BadRequestException('Note must be 1-1000 characters');
    const visible = b.visibleToUsers === true;
    await this.pool.query(`INSERT INTO dispute_events (dispute_id, actor_id, kind, body, visible_to_users) VALUES ($1,$2,'NOTE',$3,$4)`, [id, staffId, body, visible]);
    if (visible)
      for (const u of [d.opened_by, d.against_user])
        await this.pool.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'DISPUTE','Update on your dispute','Support added a message')`, [u]);
    return { saved: true };
  }

  async resolve(staffId: string, isAdmin: boolean, id: string, b: { outcome?: string; note?: string }) {
    const d = await this.staffDispute(staffId, id);
    if (!OUTCOMES.includes(b?.outcome as string)) throw new BadRequestException('Unknown outcome');
    const note = typeof b.note === 'string' ? b.note.trim() : '';
    if (note.length < 10 || note.length > 1000) throw new BadRequestException('Explain the decision in 10-1000 characters');
    if (!['OPEN', 'IN_REVIEW'].includes(d.status)) throw new ConflictException('This dispute is already closed');
    if (d.assigned_to !== staffId && !(isAdmin && d.assigned_to)) throw new ForbiddenException('Only the assigned agent or an admin can decide');

    let refundId: string | null = null;
    if (b.outcome === 'REFUND_FULL') {
      const q = await this.pool.query(`SELECT booking_status, payment_status FROM bookings WHERE id=$1`, [d.booking_id]);
      const bk = q.rows[0];
      if (!bk) throw new NotFoundException('Booking not found');
      if (bk.booking_status === 'COMPLETED') throw new ConflictException('This journey is completed. Use MANUAL_FINANCE_REVIEW so earnings are adjusted properly.');
      if (bk.payment_status !== 'SUCCESS' && bk.booking_status !== 'CANCELLED') throw new ConflictException('Nothing has been paid on this booking');
      // Repeating this call is safe: an already cancelled booking is not refunded twice.
      refundId = (await this.bookings.cancelBooking(d.booking_id, { allowBoarded: true })).refundId;
    }

    return withTransaction(this.pool, async (c) => {
      const status = b.outcome === 'NO_REFUND' ? 'REJECTED' : 'RESOLVED';
      const r = await c.query(
        `UPDATE disputes SET status=$2, outcome=$3, resolution_note=$4, resolved_at=now(), updated_at=now()
          WHERE id=$1 AND status IN ('OPEN','IN_REVIEW') RETURNING id`, [id, status, b.outcome, note]);
      if (!r.rows[0]) throw new ConflictException('This dispute was just closed by someone else');
      await c.query(`INSERT INTO dispute_events (dispute_id, actor_id, kind, body) VALUES ($1,$2,'DECISION',$3)`, [id, staffId, note]);
      for (const u of [d.opened_by, d.against_user])
        await c.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'DISPUTE','Your dispute has been decided','Open the dispute to read the decision.')`, [u]);
      if (b.outcome === 'MANUAL_FINANCE_REVIEW')
        await c.query(`INSERT INTO notifications (user_id, kind, title, body) SELECT ur.user_id,'DISPUTE','Dispute needs a finance review','Dispute ${id} needs a manual money adjustment' FROM user_roles ur WHERE ur.role='ADMIN' AND ur.status='VERIFIED'`);
      await c.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id, after) VALUES ($1,'DISPUTE_RESOLVED','dispute',$2,$3)`, [staffId, id, JSON.stringify({ outcome: b.outcome, refundStarted: !!refundId })]);
      return { status, outcome: b.outcome, refundStarted: !!refundId };
    });
  }
}
