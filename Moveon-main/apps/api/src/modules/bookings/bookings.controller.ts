import { Body, Controller, ForbiddenException, Param, Post, UseGuards, Inject } from '@nestjs/common';
import { Pool } from 'pg';
import { BookingsService } from './bookings.service';
import { JwtAuthGuard, RolesGuard, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';
import { PG_POOL } from '../../db/db.module';

@Controller('bookings')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BookingsController {
  constructor(private bookings: BookingsService, @Inject(PG_POOL) private pool: Pool) {}

  /** Only the listing's publisher / operator owner (or an ADMIN) may mark a booking completed. */
  @Post(':id/complete')
  async complete(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    const { rows } = await this.pool.query(
      `SELECT l.publisher_id, bo.owner_user_id AS operator_owner
         FROM bookings b JOIN listings l ON l.id=b.listing_id
         LEFT JOIN bus_operators bo ON bo.id=l.operator_id WHERE b.id=$1`, [id]);
    const r = rows[0];
    const isOwner = r && (r.publisher_id === user.sub || r.operator_owner === user.sub);
    if (!r || !(isOwner || user.roles.includes('ADMIN'))) throw new ForbiddenException('Not allowed');
    return this.bookings.dropoff(id);
  }

  /** Passenger who made the booking, the listing owner, or an ADMIN may cancel. */
  @Post(':id/cancel')
  async cancel(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    const { rows } = await this.pool.query(
      `SELECT b.passenger_id, l.publisher_id, bo.owner_user_id AS operator_owner
         FROM bookings b JOIN listings l ON l.id=b.listing_id
         LEFT JOIN bus_operators bo ON bo.id=l.operator_id WHERE b.id=$1`, [id]);
    const r = rows[0];
    const allowed = r && (r.passenger_id === user.sub || r.publisher_id === user.sub || r.operator_owner === user.sub || user.roles.includes('ADMIN'));
    if (!allowed) throw new ForbiddenException('Not allowed');
    return this.bookings.cancelBooking(id, { actor:user.sub, allowBoarded: user.roles.includes('ADMIN') });
  }
}
