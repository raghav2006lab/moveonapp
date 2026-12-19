import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';

export const REPORT_KINDS = ['SUSPECTED_COMMERCIAL', 'SAFETY', 'FRAUD', 'HARASSMENT', 'OTHER'] as const;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

// Must only promise what really happens. Delivery depends on the configured messaging worker.
export const EMERGENCY_GUIDANCE = [
  'If you are in immediate danger, call 112 (India emergency number).',
  'SMS delivery to trusted contacts is unconfirmed. Call or message them yourself now.',
  'Move to a public, well-lit place if you can do so safely.',
  'Do not wait for MoveOn to respond.',
];

@Injectable()
export class SafetyService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  /** SOS: records the event, queues SMS to trusted contacts, alerts support staff. Does NOT claim police were contacted. */
  async sos(userId: string, body: { bookingId?: string; lat?: number; lng?: number }) {
    const hasLoc = Number.isFinite(body?.lat) && Number.isFinite(body?.lng);
    return withTransaction(this.pool, async (c) => {
      if (body?.bookingId) {
        const b = await c.query(`SELECT 1 FROM bookings b JOIN listings l ON l.id=b.listing_id
                                 LEFT JOIN bus_operators bo ON bo.id=l.operator_id WHERE b.id=$1 AND (b.passenger_id=$2 OR coalesce(l.publisher_id,bo.owner_user_id)=$2)`, [body.bookingId, userId]);
        if (!b.rowCount) throw new ForbiddenException('Not your booking');
      }
      const e = await c.query(`INSERT INTO sos_events (user_id, booking_id, lat, lng) VALUES ($1,$2,$3,$4) RETURNING id`,
        [userId, body?.bookingId ?? null, hasLoc ? body.lat : null, hasLoc ? body.lng : null]);
      const u = await c.query(`SELECT COALESCE(full_name,'A MoveOn user') AS name FROM users WHERE id=$1`, [userId]);
      const loc = hasLoc ? ` Last location: https://maps.google.com/?q=${body.lat},${body.lng}` : '';
      const contacts = await c.query(`SELECT phone FROM emergency_contacts WHERE user_id=$1`, [userId]);
      for (const ct of contacts.rows)
        await c.query(`INSERT INTO outbox_messages (channel, to_address, body) VALUES ('SMS',$1,$2)`,
          [ct.phone, `${u.rows[0].name} triggered an SOS on MoveOn.${loc} Please contact them now.`]);
      await c.query(
        `INSERT INTO notifications (user_id, kind, title, body)
         SELECT ur.user_id,'SOS','SOS alert','SOS event ${e.rows[0].id} needs immediate attention'
           FROM user_roles ur WHERE ur.role='SUPPORT' AND ur.status='VERIFIED'`);
      return { sosId: e.rows[0].id, contactsQueued: contacts.rows.length, contactsNotified: 0, guidance: EMERGENCY_GUIDANCE };
    });
  }

  /** Live trip share link. Only the hash of the token is stored; link expires. */
  async createShare(userId: string, bookingId: string) {
    const q = await this.pool.query(
      `SELECT b.passenger_id, l.publisher_id, l.departs_at FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE b.id=$1`, [bookingId]);
    const b = q.rows[0];
    if (!b || (b.passenger_id !== userId && b.publisher_id !== userId)) throw new NotFoundException('Booking not found');
    const token = randomBytes(24).toString('base64url');
    const expires = new Date(Math.max(Date.now(), +new Date(b.departs_at)) + 12 * 3600e3);
    await this.pool.query(`INSERT INTO trip_shares (booking_id, token_hash, expires_at, created_by) VALUES ($1,$2,$3,$4)`, [bookingId, sha(token), expires, userId]);
    return { url: `${process.env.PUBLIC_BASE_URL ?? 'https://moveon.example'}/t/${token}`, expiresAt: expires };
  }

  /** Public, unauthenticated, MINIMAL view for the person the trip was shared with. */
  async publicShare(token: string) {
    const q = await this.pool.query(
      `SELECT l.origin_name, l.dest_name, l.departs_at, l.trip_status, v.registration_number, COALESCE(u.full_name,'MoveOn driver') AS driver
         FROM trip_shares s JOIN bookings b ON b.id=s.booking_id JOIN listings l ON l.id=b.listing_id
         LEFT JOIN vehicles v ON v.id=l.vehicle_id LEFT JOIN users u ON u.id=l.publisher_id
        WHERE s.token_hash=$1 AND s.expires_at > now()`, [sha(token ?? '')]);
    const r = q.rows[0];
    if (!r) throw new NotFoundException('Link expired or invalid');
    return { from: r.origin_name, to: r.dest_name, departsAt: r.departs_at, status: r.trip_status, vehicleNumber: r.registration_number, driverName: r.driver };
  }

  async report(userId: string, b: { subjectUserId?: string; listingId?: string; kind: string; details: string }) {
    if (!REPORT_KINDS.includes(b?.kind as any)) throw new BadRequestException('Unknown report kind');
    if (typeof b.details !== 'string' || b.details.trim().length < 10 || b.details.length > 2000) throw new BadRequestException('Please describe the issue (10-2000 characters)');
    if (b.kind === 'SUSPECTED_COMMERCIAL' && !b.listingId) throw new BadRequestException('Select the listing you are reporting');
    let subject = b.subjectUserId ?? null;
    if (b.listingId) {
      const l = await this.pool.query(`SELECT publisher_id FROM listings WHERE id=$1`, [b.listingId]);
      if (!l.rows[0]) throw new NotFoundException('Listing not found');
      subject = subject ?? l.rows[0].publisher_id;
    }
    if (!subject && !b.listingId) throw new BadRequestException('Specify a user or listing');
    if (subject === userId) throw new BadRequestException('You cannot report yourself');
    const dup = await this.pool.query(
      `SELECT 1 FROM reports WHERE reporter_id=$1 AND subject_user_id IS NOT DISTINCT FROM $2 AND kind=$3 AND created_at > now() - interval '24 hours'`, [userId, subject, b.kind]);
    if (dup.rowCount) throw new ConflictException('You already reported this recently. Our team is reviewing it.');
    const r = await this.pool.query(
      `INSERT INTO reports (reporter_id, subject_user_id, listing_id, kind, details) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [userId, subject, b.listingId ?? null, b.kind, b.details.trim()]);
    return { reportId: r.rows[0].id, status: 'RECEIVED' };
  }

  /** The reported user may appeal an action or temporary restriction. */
  async appeal(userId: string, reportId: string, text: string) {
    if (typeof text !== 'string' || text.trim().length < 10 || text.length > 2000) throw new BadRequestException('Please explain your appeal (10-2000 characters)');
    return withTransaction(this.pool, async (c) => {
      const q = await c.query(`SELECT subject_user_id, status FROM reports WHERE id=$1 FOR UPDATE`, [reportId]);
      const r = q.rows[0];
      if (!r || r.subject_user_id !== userId) throw new NotFoundException('Report not found');
      if (!['ACTION_TAKEN', 'TEMP_RESTRICTED'].includes(r.status)) throw new ConflictException('This report cannot be appealed');
      await c.query(`UPDATE reports SET status='APPEALED', updated_at=now() WHERE id=$1`, [reportId]);
      await c.query(`INSERT INTO report_events (report_id, actor_id, kind, body) VALUES ($1,$2,'APPEAL',$3)`, [reportId, userId, text.trim()]);
      return { status: 'APPEALED' };
    });
  }

  async block(userId: string, targetId: string) {
    if (!targetId || targetId === userId) throw new BadRequestException('Invalid user');
    await this.pool.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [userId, targetId]);
    return { blocked: true };
  }
  async unblock(userId: string, targetId: string) {
    await this.pool.query(`DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2`, [userId, targetId]);
    return { blocked: false };
  }

  /** Reviews only after a COMPLETED booking, by either party, once. */
  async review(userId: string, b: { bookingId: string; rating: number; comment?: string }) {
    if (!Number.isInteger(b?.rating) || b.rating < 1 || b.rating > 5) throw new BadRequestException('Rating must be 1-5');
    if (b.comment && b.comment.length > 500) throw new BadRequestException('Comment too long');
    const q = await this.pool.query(
      `SELECT b.passenger_id, b.booking_status, COALESCE(l.publisher_id, bo.owner_user_id) AS owner_id
         FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN bus_operators bo ON bo.id=l.operator_id WHERE b.id=$1`, [b.bookingId]);
    const r = q.rows[0];
    if (!r || (r.passenger_id !== userId && r.owner_id !== userId)) throw new NotFoundException('Booking not found');
    if (r.booking_status !== 'COMPLETED') throw new ConflictException('You can review after the journey is completed');
    const reviewee = r.passenger_id === userId ? r.owner_id : r.passenger_id;
    await this.pool.query(`INSERT INTO reviews (booking_id, reviewer_id, reviewee_id, rating, comment) VALUES ($1,$2,$3,$4,$5)`,
      [b.bookingId, userId, reviewee, b.rating, b.comment ?? null]); // UNIQUE(booking_id, reviewer_id) => 409 on duplicate
    return { reviewed: true };
  }
}
