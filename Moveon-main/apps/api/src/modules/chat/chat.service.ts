import {checkChat} from '../../common/chat-policy';
import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, MessageEvent, NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Observable } from 'rxjs';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { requireUuid } from '../../common/uuid';
import { REALTIME_BUS, RealtimeBus } from '../realtime/realtime.bus';
import { toSse } from '../realtime/sse';
import { CALL_MASKING_PROVIDER, CallMaskingProvider } from './call-masking.provider';

const MAX_MESSAGES_PER_MINUTE = 20;
const MAX_OPEN_SUPPORT_CHATS = 3;
const MAX_CALLS_PER_BOOKING_HOUR = 5;

/**
 * Chat rules:
 *  - Booking chat exists only between the passenger and the trip owner, only for a CONFIRMED/COMPLETED + paid booking,
 *    and closes 48h after departure or when the booking is cancelled.
 *  - Blocking someone stops messaging in both directions (it does not affect tracking/SOS on a live paid trip).
 *  - Staff cannot browse chats. They see messages only (a) after claiming a SUPPORT conversation the user started, or
 *    (b) as a snapshot attached to a report the user filed.
 *  - Sends are idempotent (client_id) and rate limited.
 */
@Injectable()
export class ChatService {
  constructor(
    @Inject(PG_POOL) private pool: Pool,
    @Inject(REALTIME_BUS) private bus: RealtimeBus,
    @Inject(CALL_MASKING_PROVIDER) private calls: CallMaskingProvider,
  ) {}

  // ------------------------------------------------------------------ helpers

  private async bookingParty(bookingId: string) {
    const q = await this.pool.query(
      `SELECT b.id, b.passenger_id, b.booking_status, b.payment_status,
              COALESCE(l.publisher_id, bo.owner_user_id) AS owner_id,
              (l.departs_at + interval '48 hours' > now()) AS in_window
         FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN bus_operators bo ON bo.id=l.operator_id WHERE b.id=$1`, [bookingId]);
    return q.rows[0];
  }

  private chatOpen(r: any) {
    return ['CONFIRMED', 'COMPLETED'].includes(r.booking_status) && r.in_window;
  }

  private async assertNotBlocked(a: string, b: string) {
    const q = await this.pool.query(`SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)`, [a, b]);
    if (q.rowCount) throw new ForbiddenException('You cannot message this user');
  }

  private async conv(userId: string, id: string) {
    requireUuid(id, 'Conversation');
    const q = await this.pool.query(`SELECT * FROM conversations WHERE id=$1`, [id]);
    const c = q.rows[0];
    if (!c || (c.user_a !== userId && c.user_b !== userId)) throw new NotFoundException('Conversation not found');
    return c;
  }

  // ---------------------------------------------------------- booking conversations

  async openForBooking(userId: string, bookingId: string) {
    requireUuid(bookingId, 'Booking');
    const r = await this.bookingParty(bookingId);
    if (!r || (r.passenger_id !== userId && r.owner_id !== userId)) throw new NotFoundException('Booking not found');
    const ex = await this.pool.query(`SELECT id FROM conversations WHERE booking_id=$1 AND kind='BOOKING'`, [bookingId]);
    if (ex.rows[0]) return { conversationId: ex.rows[0].id as string };
    if (!this.chatOpen(r)) throw new ConflictException('Chat opens once a booking is confirmed, and closes 48 hours after departure');
    await this.assertNotBlocked(r.passenger_id, r.owner_id);
    const ins = await this.pool.query(
      `INSERT INTO conversations (kind, booking_id, user_a, user_b) VALUES ('BOOKING',$1,$2,$3)
       ON CONFLICT (booking_id) WHERE kind='BOOKING' DO NOTHING RETURNING id`, [bookingId, r.passenger_id, r.owner_id]);
    if (ins.rows[0]) return { conversationId: ins.rows[0].id as string };
    const again = await this.pool.query(`SELECT id FROM conversations WHERE booking_id=$1 AND kind='BOOKING'`, [bookingId]);
    return { conversationId: again.rows[0].id as string };
  }

  // ------------------------------------------------------------------ messaging

  async send(userId: string, convId: string, b: { text: string; clientId: string }) {
    const text = typeof b?.text === 'string' ? b.text.trim() : '';
    if (text.length < 1 || text.length > 1000) throw new BadRequestException('Message must be 1-1000 characters');
    if (typeof b.clientId !== 'string' || b.clientId.length < 8 || b.clientId.length > 64) throw new BadRequestException('clientId is required');
    const c = await this.conv(userId, convId);
    if (c.closed_at) throw new ConflictException('This conversation is closed');
    if (c.kind === 'BOOKING') {
      checkChat(text);
      const r = await this.bookingParty(c.booking_id);
      if (!r || !this.chatOpen(r)) throw new ConflictException('Chat is closed for this booking');
      await this.assertNotBlocked(c.user_a, c.user_b);
    }
    const n = await this.pool.query(`SELECT count(*)::int AS n FROM messages WHERE sender_id=$1 AND created_at > now() - interval '1 minute'`, [userId]);
    if (n.rows[0].n >= MAX_MESSAGES_PER_MINUTE) throw new HttpException('You are sending messages too fast', HttpStatus.TOO_MANY_REQUESTS);
    const recipient: string | null = c.user_a === userId ? c.user_b : c.user_a;

    const out = await withTransaction(this.pool, async (tx) => {
      const ins = await tx.query(
        `INSERT INTO messages (conversation_id, sender_id, body, client_id) VALUES ($1,$2,$3,$4)
         ON CONFLICT (conversation_id, sender_id, client_id) DO NOTHING RETURNING id, created_at`, [convId, userId, text, b.clientId]);
      if (!ins.rows[0]) {
        const ex = await tx.query(`SELECT id, created_at FROM messages WHERE conversation_id=$1 AND sender_id=$2 AND client_id=$3`, [convId, userId, b.clientId]);
        return { id: Number(ex.rows[0].id), createdAt: ex.rows[0].created_at as Date, replay: true };
      }
      await tx.query(`UPDATE conversations SET last_message_at=now() WHERE id=$1`, [convId]);
      if (recipient)
        await tx.query(
          `INSERT INTO notifications (user_id, kind, title, body)
           SELECT $1,'CHAT','New message','You have a new message in MoveOn'
            WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE user_id=$1 AND kind='CHAT' AND read_at IS NULL AND created_at > now() - interval '2 minutes')`, [recipient]);
      return { id: Number(ins.rows[0].id), createdAt: ins.rows[0].created_at as Date, replay: false };
    });
    if (!out.replay) this.bus.publish(`chat:${convId}`, { id: out.id, senderId: userId, body: text, createdAt: out.createdAt, clientId: b.clientId });
    return out;
  }

  async messages(userId: string, convId: string, q: { after?: string; before?: string; limit?: string }) {
    await this.conv(userId, convId);
    const lim = Math.min(Math.max(Number(q.limit ?? 50) || 50, 1), 100);
    const cols = `id, sender_id, body, created_at, client_id`;
    let rows: any[];
    if (q.after !== undefined) {
      const after = Number(q.after);
      if (!Number.isInteger(after) || after < 0) throw new BadRequestException('Invalid cursor');
      rows = (await this.pool.query(`SELECT ${cols} FROM messages WHERE conversation_id=$1 AND id > $2 ORDER BY id ASC LIMIT $3`, [convId, after, lim])).rows;
    } else if (q.before !== undefined) {
      const before = Number(q.before);
      if (!Number.isInteger(before) || before < 1) throw new BadRequestException('Invalid cursor');
      rows = (await this.pool.query(`SELECT ${cols} FROM messages WHERE conversation_id=$1 AND id < $2 ORDER BY id DESC LIMIT $3`, [convId, before, lim])).rows.reverse();
    } else {
      rows = (await this.pool.query(`SELECT ${cols} FROM messages WHERE conversation_id=$1 ORDER BY id DESC LIMIT $2`, [convId, lim])).rows.reverse();
    }
    return rows.map((m) => ({ id: Number(m.id), senderId: m.sender_id, body: m.body, createdAt: m.created_at, clientId: m.client_id, mine: m.sender_id === userId }));
  }

  async receipt(userId:string,convId:string){
    await this.conv(userId,convId);
    const r=await this.pool.query('SELECT last_read_message_id FROM conversation_reads WHERE conversation_id=$1 AND user_id<>$2',[convId,userId]);
    return {seenThrough:Number(r.rows[0]?.last_read_message_id||0)};
  }

  async markRead(userId: string, convId: string, upTo: number) {
    await this.conv(userId, convId);
    if (!Number.isInteger(upTo) || upTo < 1) throw new BadRequestException('upTo must be a message id');
    await this.pool.query(
      `INSERT INTO conversation_reads (conversation_id, user_id, last_read_message_id)
       SELECT $1, $2, LEAST($3::bigint, COALESCE(max(id),0)) FROM messages WHERE conversation_id=$1
       ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_read_message_id = GREATEST(conversation_reads.last_read_message_id, EXCLUDED.last_read_message_id)`,
      [convId, userId, upTo]);
    return { read: true };
  }

  async inbox(userId: string) {
    const { rows } = await this.pool.query(
      `SELECT c.id, c.kind, c.booking_id, c.subject, c.closed_at, c.last_message_at,
              CASE WHEN c.kind='SUPPORT' AND c.user_a=$1 THEN 'MoveOn Support' ELSE COALESCE(u.full_name,'MoveOn user') END AS other_name,
              (SELECT count(*) FROM messages m WHERE m.conversation_id=c.id AND m.sender_id <> $1
                  AND m.id > COALESCE((SELECT r.last_read_message_id FROM conversation_reads r WHERE r.conversation_id=c.id AND r.user_id=$1),0))::int AS unread,
              (SELECT body FROM messages m WHERE m.conversation_id=c.id ORDER BY m.id DESC LIMIT 1) AS last_body
         FROM conversations c LEFT JOIN users u ON u.id = CASE WHEN c.user_a=$1 THEN c.user_b ELSE c.user_a END
        WHERE c.user_a=$1 OR c.user_b=$1 ORDER BY c.last_message_at DESC NULLS LAST LIMIT 50`, [userId]);
    return rows.map((r) => ({
      id: r.id, kind: r.kind, bookingId: r.booking_id, subject: r.subject, closed: !!r.closed_at, otherName: r.other_name,
      lastMessage: r.last_body, lastMessageAt: r.last_message_at, unread: r.unread,
    }));
  }

  async stream(userId: string, convId: string): Promise<Observable<MessageEvent>> {
    await this.conv(userId, convId);
    return toSse(this.bus.subscribe(`chat:${convId}`));
  }

  // --------------------------------------------------------------------- report

  /** Report the other person in a conversation. A snapshot of the last messages is attached as evidence for staff. */
  async report(userId: string, convId: string, details: string) {
    const c = await this.conv(userId, convId);
    const other: string | null = c.user_a === userId ? c.user_b : c.user_a;
    if (!other) throw new BadRequestException('There is nobody to report in this conversation yet');
    if (typeof details !== 'string' || details.trim().length < 10 || details.length > 2000) throw new BadRequestException('Please describe the issue (10-2000 characters)');
    const dup = await this.pool.query(
      `SELECT 1 FROM reports WHERE reporter_id=$1 AND subject_user_id=$2 AND kind='HARASSMENT' AND created_at > now() - interval '24 hours'`, [userId, other]);
    if (dup.rowCount) throw new ConflictException('You already reported this user recently. Our team is reviewing it.');
    return withTransaction(this.pool, async (tx) => {
      const r = await tx.query(`INSERT INTO reports (reporter_id, subject_user_id, kind, details) VALUES ($1,$2,'HARASSMENT',$3) RETURNING id`, [userId, other, details.trim()]);
      const m = await tx.query(`SELECT sender_id, body, created_at FROM messages WHERE conversation_id=$1 ORDER BY id DESC LIMIT 20`, [convId]);
      const lines = m.rows.reverse().map((x) => `${new Date(x.created_at).toISOString()} ${x.sender_id === userId ? 'reporter' : 'reported'}: ${x.body}`);
      await tx.query(`INSERT INTO report_events (report_id, actor_id, kind, body) VALUES ($1,$2,'EVIDENCE',$3)`,
        [r.rows[0].id, userId, `Chat snapshot (conversation ${convId}, booking ${c.booking_id ?? 'none'}, last ${lines.length} messages)\n${lines.join('\n')}`]);
      return { reportId: r.rows[0].id, status: 'RECEIVED' };
    });
  }

  // -------------------------------------------------------------------- support

  async startSupport(userId: string, b: { bookingId?: string; subject?: string; text: string }) {
    const text = typeof b?.text === 'string' ? b.text.trim() : '';
    if (text.length < 1 || text.length > 1000) throw new BadRequestException('Message must be 1-1000 characters');
    const subject = typeof b.subject === 'string' ? b.subject.trim().slice(0, 100) : null;
    if (b.bookingId !== undefined) {
      requireUuid(b.bookingId, 'Booking');
      const r = await this.bookingParty(b.bookingId);
      if (!r || (r.passenger_id !== userId && r.owner_id !== userId)) throw new NotFoundException('Booking not found');
    }
    const open = await this.pool.query(`SELECT count(*)::int AS n FROM conversations WHERE kind='SUPPORT' AND user_a=$1 AND closed_at IS NULL`, [userId]);
    if (open.rows[0].n >= MAX_OPEN_SUPPORT_CHATS) throw new ConflictException('You already have open support chats. Please continue in one of those.');
    return withTransaction(this.pool, async (tx) => {
      const c = await tx.query(
        `INSERT INTO conversations (kind, booking_id, user_a, subject, last_message_at) VALUES ('SUPPORT',$1,$2,$3, now()) RETURNING id`, [b.bookingId ?? null, userId, subject || null]);
      await tx.query(`INSERT INTO messages (conversation_id, sender_id, body, client_id) VALUES ($1,$2,$3,$4)`, [c.rows[0].id, userId, text, randomUUID()]);
      await tx.query(
        `INSERT INTO notifications (user_id, kind, title, body)
         SELECT ur.user_id,'SUPPORT_CHAT','New support chat','A customer is waiting' FROM user_roles ur WHERE ur.role='SUPPORT' AND ur.status='VERIFIED'`);
      return { conversationId: c.rows[0].id as string };
    });
  }

  async supportQueue(staffId: string) {
    const { rows } = await this.pool.query(
      `SELECT c.id, c.subject, c.booking_id, c.created_at, c.last_message_at, (c.user_b IS NOT NULL) AS assigned_to_me
         FROM conversations c WHERE c.kind='SUPPORT' AND c.closed_at IS NULL AND c.user_a <> $1 AND (c.user_b IS NULL OR c.user_b=$1)
        ORDER BY c.created_at ASC LIMIT 100`, [staffId]);
    return rows.map((r) => ({ id: r.id, subject: r.subject, bookingId: r.booking_id, createdAt: r.created_at, lastMessageAt: r.last_message_at, assignedToMe: r.assigned_to_me }));
  }

  async claim(staffId: string, id: string) {
    requireUuid(id, 'Conversation');
    return withTransaction(this.pool, async (tx) => {
      const r = await tx.query(
        `UPDATE conversations SET user_b=$2 WHERE id=$1 AND kind='SUPPORT' AND user_b IS NULL AND closed_at IS NULL AND user_a <> $2 RETURNING user_a`, [id, staffId]);
      if (!r.rows[0]) throw new ConflictException('This chat was already claimed, is closed, or is yours');
      await tx.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id) VALUES ($1,'SUPPORT_CHAT_CLAIMED','conversation',$2)`, [staffId, id]);
      await tx.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'SUPPORT_CHAT','MoveOn Support joined your chat','A support agent is now replying')`, [r.rows[0].user_a]);
      return { claimed: true };
    });
  }

  async closeSupport(staffId: string, id: string) {
    requireUuid(id, 'Conversation');
    return withTransaction(this.pool, async (tx) => {
      const r = await tx.query(`UPDATE conversations SET closed_at=now() WHERE id=$1 AND kind='SUPPORT' AND user_b=$2 AND closed_at IS NULL RETURNING id`, [id, staffId]);
      if (!r.rows[0]) throw new ConflictException('Only the assigned agent can close an open support chat');
      await tx.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id) VALUES ($1,'SUPPORT_CHAT_CLOSED','conversation',$2)`, [staffId, id]);
      return { closed: true };
    });
  }

  // -------------------------------------------------------------- masked calling

  async startMaskedCall(userId: string, bookingId: string) {
    requireUuid(bookingId, 'Booking');
    const r = await this.bookingParty(bookingId);
    if (!r || (r.passenger_id !== userId && r.owner_id !== userId)) throw new NotFoundException('Booking not found');
    if (r.booking_status !== 'CONFIRMED' || !r.in_window) throw new ConflictException('Calling is available for confirmed, upcoming trips');
    if (!this.calls.supported)
      throw new HttpException({ statusCode: 501, supported: false, message: 'Masked calling is not available yet. Please use in-app chat.' }, HttpStatus.NOT_IMPLEMENTED);
    await this.assertNotBlocked(r.passenger_id, r.owner_id);
    const calleeId = r.passenger_id === userId ? r.owner_id : r.passenger_id;
    const n = await this.pool.query(`SELECT count(*)::int AS n FROM call_sessions WHERE booking_id=$1 AND caller_id=$2 AND created_at > now() - interval '1 hour'`, [bookingId, userId]);
    if (n.rows[0].n >= MAX_CALLS_PER_BOOKING_HOUR) throw new HttpException('Too many call attempts. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    const ph = await this.pool.query(`SELECT id, phone FROM users WHERE id = ANY($1::uuid[])`, [[userId, calleeId]]);
    const callerPhone = ph.rows.find((x) => x.id === userId)?.phone;
    const calleePhone = ph.rows.find((x) => x.id === calleeId)?.phone;
    if (!callerPhone || !calleePhone) throw new ConflictException('Phone number unavailable');
    const s = await this.calls.createSession({ bookingId, callerPhone, calleePhone, ttlSeconds: 600 });
    await this.pool.query(`INSERT INTO call_sessions (booking_id, caller_id, callee_id, provider_ref, expires_at) VALUES ($1,$2,$3,$4,$5)`, [bookingId, userId, calleeId, s.providerRef, s.expiresAt]);
    return { proxyNumber: s.proxyNumber, expiresAt: s.expiresAt };
  }
}
