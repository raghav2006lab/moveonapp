import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';

const MAX_OTP_ATTEMPTS = 5;
const OTP_WINDOW_HOURS = 3;

function otpSecret() {
  const s = process.env.TRIP_OTP_SECRET ?? process.env.JWT_SECRET;
  if (!s && process.env.NODE_ENV === 'production') throw new Error('TRIP_OTP_SECRET must be set in production');
  return s ?? 'dev-only-insecure-secret';
}
/** Deterministic 4-digit OTP per booking, so the passenger can re-open it without us storing plaintext. */
export const tripOtp = (bookingId: string) =>
  String(createHmac('sha256', otpSecret()).update(`trip-otp:${bookingId}`).digest().readUInt32BE(0) % 10000).padStart(4, '0');

@Injectable()
export class TripsService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  /** Passenger reads the OTP to tell the driver/publisher at pickup. */
  async getOtp(passengerId: string, bookingId: string) {
    const { rows } = await this.pool.query(
      `SELECT b.passenger_id, b.booking_status, b.payment_status, l.trip_status, l.departs_at
         FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE b.id=$1`, [bookingId]);
    const b = rows[0];
    if (!b || b.passenger_id !== passengerId) throw new NotFoundException('Booking not found');
    if (b.booking_status !== 'CONFIRMED') throw new ConflictException('Booking is not confirmed');
    if (['COMPLETED', 'CANCELLED'].includes(b.trip_status)) throw new ConflictException('Trip is not active');
    if (new Date(b.departs_at).getTime() - Date.now() > OTP_WINDOW_HOURS * 3600e3) throw new ConflictException(`Trip OTP is available ${OTP_WINDOW_HOURS} hours before departure`);
    return { otp: tripOtp(bookingId) };
  }

  /** Publisher/operator enters the passenger's OTP at pickup. Required before a booking can be completed. */
  async verifyOtp(publisherId: string, bookingId: string, code: string) {
    if (!/^\d{4}$/.test(code ?? '')) throw new BadRequestException('Enter the 4-digit code');
    return withTransaction(this.pool, async (c) => {
      const q = await c.query(
        `SELECT b.id, b.passenger_id, b.booking_status, b.payment_status, b.otp_attempts, b.pickup_verified_at,
                l.trip_status,l.departs_at,l.id AS listing_id, l.publisher_id, bo.owner_user_id AS operator_owner
           FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN bus_operators bo ON bo.id=l.operator_id
          WHERE b.id=$1 FOR UPDATE OF b`, [bookingId]);
      const b = q.rows[0];
      if (!b || (b.publisher_id !== publisherId && b.operator_owner !== publisherId)) throw new ForbiddenException('Not allowed');
      if (b.booking_status !== 'CONFIRMED') throw new ConflictException('Booking is not confirmed');
      if (!['SCHEDULED','STARTED','IN_PROGRESS'].includes(b.trip_status) || new Date(b.departs_at).getTime()-Date.now()>OTP_WINDOW_HOURS*3600000) throw new ConflictException('Outside pickup window');
      if (b.pickup_verified_at) return { verified: true, alreadyVerified: true };
      if (b.otp_attempts >= MAX_OTP_ATTEMPTS) throw new HttpException('Too many incorrect attempts. Contact support.', HttpStatus.TOO_MANY_REQUESTS);

      const a = Buffer.from(tripOtp(bookingId)); const given = Buffer.from(code);
      if (a.length !== given.length || !timingSafeEqual(a, given)) {
        await c.query(`UPDATE bookings SET otp_attempts = otp_attempts + 1 WHERE id=$1`, [bookingId]);
        // The increment must survive even though we reject; commit by returning a marker instead of throwing.
        return { verified: false, attemptsLeft: MAX_OTP_ATTEMPTS - b.otp_attempts - 1 };
      }
      await c.query(`UPDATE bookings SET pickup_verified_at=now() WHERE id=$1`, [bookingId]);
      await c.query(`UPDATE listings SET trip_status='STARTED' WHERE id=$1 AND trip_status='SCHEDULED'`, [b.listing_id]);
      await c.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'TRIP_STARTED','Trip started','Your journey has started. Share your trip with someone you trust.')`, [b.passenger_id]);
      return { verified: true };
    });
  }
}
