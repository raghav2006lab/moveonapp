import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { BusService } from './bus.service';
import { parseTicket, signatureValid, ticketToken } from './ticket';

const OPENS_HOURS_BEFORE = 3;
const CLOSES_HOURS_AFTER = 24;

@Injectable()
export class TicketsService {
  constructor(@Inject(PG_POOL) private pool: Pool, private bus: BusService) {}

  private async heldSeats(db: Pool | PoolClient, listingId: string, bookingId: string): Promise<string[]> {
    const q = await db.query(`SELECT seat_label FROM seats WHERE listing_id=$1 AND booking_id=$2 AND state='BOOKED' ORDER BY seat_label`,
      [listingId, bookingId]);
    return q.rows.map((r) => r.seat_label);
  }

  /** Issued only for a paid, confirmed bus booking that actually holds every seat it paid for. */
  async ticket(passengerId: string, bookingId: string) {
    const q = await this.pool.query(
      `SELECT b.listing_id, b.booking_status, b.payment_status, b.seats_count, l.origin_name, l.dest_name, l.departs_at, o.company_name
         FROM bookings b JOIN listings l ON l.id=b.listing_id JOIN bus_operators o ON o.id=l.operator_id
        WHERE b.id=$1 AND b.passenger_id=$2 AND b.category='BUS'`, [bookingId, passengerId]);
    const b = q.rows[0];
    if (!b) throw new NotFoundException('Ticket not found');
    if (b.booking_status !== 'CONFIRMED' || b.payment_status !== 'SUCCESS') throw new ConflictException('Ticket is available only for a paid, confirmed booking');
    const seats = await this.heldSeats(this.pool, b.listing_id, bookingId);
    if (seats.length !== b.seats_count) throw new ConflictException('Your seats could not be confirmed. Please contact support.');
    return { bookingId, qr: ticketToken(bookingId, b.listing_id), operator: b.company_name, from: b.origin_name, to: b.dest_name, departsAt: b.departs_at, seats };
  }

  /** The operator scans at boarding. Success records the pickup verification that completion requires. */
  async board(userId: string, listingId: string, token: unknown) {
    const parsed = parseTicket(token);
    if (!parsed) throw new BadRequestException('Not a MoveOn ticket');
    return withTransaction(this.pool, async (c) => {
      const l = await this.bus.ownListing(c, userId, listingId);
      const q = await c.query(
        `SELECT listing_id, passenger_id, booking_status, payment_status, seats_count, pickup_verified_at
           FROM bookings WHERE id=$1 FOR UPDATE`, [parsed.bookingId]);
      const b = q.rows[0];
      if (!b || b.listing_id !== l.id || !signatureValid(parsed.signature, parsed.bookingId, l.id))
        throw new BadRequestException('This ticket is not valid for this bus');
      if (b.booking_status !== 'CONFIRMED' || b.payment_status !== 'SUCCESS') throw new ConflictException('Booking is cancelled, unpaid or already completed');
      const hours = (Date.now() - new Date(l.departs_at).getTime()) / 3600e3;
      if (hours < -OPENS_HOURS_BEFORE || hours > CLOSES_HOURS_AFTER) throw new ConflictException('Boarding is not open for this journey');
      const seats = await this.heldSeats(c, l.id, parsed.bookingId);
      if (seats.length !== b.seats_count) throw new ConflictException('Seats are not held for this booking. Do not board; contact support.');
      if (b.pickup_verified_at) return { boarded: true, alreadyBoarded: true, seats };
      await c.query(`UPDATE bookings SET pickup_verified_at=now() WHERE id=$1`, [parsed.bookingId]);
      await c.query(`UPDATE listings SET trip_status='STARTED' WHERE id=$1 AND trip_status='SCHEDULED'`, [l.id]);
      await c.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'TRIP_STARTED','Boarding confirmed','Have a safe journey.')`, [b.passenger_id]);
      return { boarded: true, alreadyBoarded: false, seats };
    });
  }
}
