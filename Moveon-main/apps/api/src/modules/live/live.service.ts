import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { MAPS_PROVIDER, MapsProvider } from './maps.provider';

const SHARE_BEFORE_MS = 60 * 60e3;
const SHARE_AFTER_MS = 24 * 3600e3;
const inWindow = (departsAt: string | Date) => {
  const t = Date.now() - new Date(departsAt).getTime();
  return t >= -SHARE_BEFORE_MS && t <= SHARE_AFTER_MS;
};

@Injectable()
export class LiveService {
  constructor(@Inject(PG_POOL) private pool: Pool, @Inject(MAPS_PROVIDER) private maps: MapsProvider) {}

  /** Only the publisher or operator owner can report the vehicle's position, around departure time. */
  async reportPosition(userId: string, listingId: string, body: { lat?: unknown; lng?: unknown }) {
    const lat = body?.lat, lng = body?.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180))
      throw new BadRequestException('lat and lng are required');
    const q = await this.pool.query(
      `SELECT l.departs_at, l.trip_status FROM listings l LEFT JOIN bus_operators o ON o.id=l.operator_id
        WHERE l.id=$1 AND COALESCE(l.publisher_id, o.owner_user_id)=$2`, [listingId, userId]);
    const l = q.rows[0];
    if (!l) throw new ForbiddenException('Not your journey');
    if (['COMPLETED', 'CANCELLED'].includes(l.trip_status) || !inWindow(l.departs_at))
      throw new ConflictException('Location sharing is not open for this journey');
    await this.pool.query(
      `INSERT INTO trip_positions (listing_id, lat, lng) VALUES ($1,$2,$3)
       ON CONFLICT (listing_id) DO UPDATE SET lat=$2, lng=$3, updated_at=now()`, [listingId, lat, lng]);
    return { saved: true };
  }

  /** Only the passenger of a confirmed booking sees the position. */
  async position(userId: string, bookingId: string, at?: { lat: number; lng: number }) {
    const q = await this.pool.query(
      `SELECT l.departs_at, l.trip_status, p.lat, p.lng, p.updated_at
         FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN trip_positions p ON p.listing_id=l.id
        WHERE b.id=$1 AND b.passenger_id=$2 AND b.booking_status='CONFIRMED'`, [bookingId, userId]);
    const r = q.rows[0];
    if (!r) throw new NotFoundException('No active booking');
    if (r.lat === null || ['COMPLETED', 'CANCELLED'].includes(r.trip_status) || !inWindow(r.departs_at))
      return { position: null, etaMinutes: null };
    const etaMinutes = at ? await this.maps.etaMinutes({ lat: r.lat, lng: r.lng }, at) : null;
    return { position: { lat: r.lat, lng: r.lng, updatedAt: r.updated_at }, etaMinutes };
  }

  private async chatBooking(userId: string, bookingId: string) {
    const q = await this.pool.query(
      `SELECT b.booking_status, b.passenger_id, COALESCE(l.publisher_id, o.owner_user_id) AS owner_id
         FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN bus_operators o ON o.id=l.operator_id
        WHERE b.id=$1`, [bookingId]);
    const b = q.rows[0];
    if (!b || (b.passenger_id !== userId && b.owner_id !== userId)) throw new NotFoundException('Booking not found');
    return { status: b.booking_status as string, other: (b.passenger_id === userId ? b.owner_id : b.passenger_id) as string };
  }

  async messages(userId: string, bookingId: string, after = '0') {
    await this.chatBooking(userId, bookingId);
    if (!/^\d{1,15}$/.test(after)) throw new BadRequestException('Invalid cursor');
    const q = await this.pool.query(
      `SELECT id, sender_id=$2 AS mine, body, created_at AS "createdAt" FROM booking_messages
        WHERE booking_id=$1 AND id>$3 ORDER BY id LIMIT 100`, [bookingId, userId, after]);
    return q.rows;
  }

  async send(userId: string, bookingId: string, text: unknown) {
    const b = await this.chatBooking(userId, bookingId);
    const body = typeof text === 'string' ? text.trim() : '';
    if (!body || body.length > 1000) throw new BadRequestException('Message must be 1 to 1000 characters');
    if (b.status !== 'CONFIRMED') throw new ConflictException('Chat is open only for confirmed bookings');
    const blocked = await this.pool.query(
      `SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)`, [userId, b.other]);
    if (blocked.rowCount) throw new ForbiddenException('You cannot message this user');
    const q = await this.pool.query(
      `INSERT INTO booking_messages (booking_id, sender_id, body) VALUES ($1,$2,$3) RETURNING id`, [bookingId, userId, body]);
    return { id: q.rows[0].id };
  }
}
