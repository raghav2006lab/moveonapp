import {sandbox,sandboxQR} from '../../sandbox';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { requireUuid } from '../../common/uuid';

const BASE = `SELECT b.dropped_at,b.id,b.listing_id,coalesce(p.lat,l.origin_lat) origin_lat,coalesce(p.lng,l.origin_lng) origin_lng,coalesce(d.lat,l.dest_lat) dest_lat,coalesce(d.lng,l.dest_lng) dest_lng, b.category, b.seats_count, b.full_vehicle, b.booking_status, b.payment_status, b.base_amount, b.cashback_applied, b.payable,
                    b.pickup_verified_at IS NOT NULL AS boarded, coalesce(p.name,l.origin_name) origin_name, coalesce(b.new_stop,d.name,l.dest_name) as dest_name, l.departs_at, CASE WHEN b.dropped_at IS NOT NULL THEN 'COMPLETED' ELSE l.trip_status END AS trip_status,
                    COALESCE(bo.company_name, ou.full_name, 'MoveOn partner') AS owner_name
               FROM bookings b JOIN listings l ON l.id=b.listing_id
               LEFT JOIN listing_stops p ON p.id=b.boarding_stop LEFT JOIN listing_stops d ON d.id=b.alighting_stop
               LEFT JOIN bus_operators bo ON bo.id=l.operator_id LEFT JOIN users ou ON ou.id=l.publisher_id`;

const summary = (r: any) => ({
  bookingId: r.id, category: r.category, origin: r.origin_name, destination: r.dest_name, departsAt: r.departs_at, seats: r.seats_count,
  bookingStatus: sandbox&&r.dropped_at?'COMPLETED':r.booking_status, paymentStatus: r.payment_status, tripStatus: r.trip_status,
  basePaise: Number(r.base_amount), cashbackPaise: Number(r.cashback_applied), payablePaise: Number(r.payable),
});

/** A passenger's own bookings. The four statuses stay separate: paid never means the journey is done. */
@Injectable()
export class MyBookingsService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  async published(userId:string) {
    const {rows}=await this.pool.query(`SELECT l.id,l.origin_name AS origin,l.dest_name AS destination,
      l.departs_at AS "departsAt",l.trip_status AS "tripStatus",l.total_seats AS seats,
      count(b.id) FILTER (WHERE b.booking_status IN ('CONFIRMED','COMPLETED'))::int AS bookings
      FROM listings l LEFT JOIN bus_operators op ON op.id=l.operator_id
      LEFT JOIN bookings b ON b.listing_id=l.id
      WHERE COALESCE(l.publisher_id,op.owner_user_id)=$1
      GROUP BY l.id ORDER BY l.created_at DESC LIMIT 50`,[userId]);
    return rows;
  }

  async list(userId: string) {
    const { rows } = await this.pool.query(`${BASE} WHERE b.passenger_id=$1 ORDER BY l.departs_at DESC LIMIT 50`, [userId]);
    return rows.map(summary);
  }

  async one(userId: string, id: string) {
    requireUuid(id, 'Booking');
    const { rows } = await this.pool.query(
      `${BASE.replace('FROM bookings b', `,
         ARRAY(SELECT s.seat_label FROM seats s WHERE s.booking_id=b.id AND s.state IN ('LOCKED','BOOKED') ORDER BY 1) AS seat_labels,
         (SELECT json_build_object('status', r.status, 'amountPaise', r.amount::bigint) FROM refunds r WHERE r.booking_id=b.id ORDER BY r.created_at DESC LIMIT 1) AS refund
         FROM bookings b`)} WHERE b.id=$1 AND b.passenger_id=$2`, [id, userId]);
    const r = rows[0];
    if (!r) throw new NotFoundException('Booking not found');
    return {
      ...summary(r), listingId:r.listing_id, from:{name:r.origin_name,lat:r.origin_lat,lng:r.origin_lng}, to:{name:r.dest_name,lat:r.dest_lat,lng:r.dest_lng}, fullVehicle: r.full_vehicle, boarded: r.boarded, ownerName: r.owner_name,
      seatLabels: r.seat_labels as string[], refund: r.refund ? { status: r.refund.status, amountPaise: Number(r.refund.amountPaise) } : null,
    };
  }
}
