import { Inject, Injectable, ConflictException } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';

const LOCK_TTL_MINUTES = 8;

@Injectable()
export class SeatInventoryService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  /**
   * Atomically lock seats for a booking. Uses row locks so two users can never
   * hold the same seat. Expired locks are treated as available.
   */
  async lockSeats(listingId: string, labels: string[], bookingId: string): Promise<void> {
    await withTransaction(this.pool, async (c) => {
      const { rows } = await c.query(
        `SELECT seat_label FROM seats
         WHERE listing_id = $1 AND seat_label = ANY($2)
           AND (state = 'AVAILABLE' OR (state = 'LOCKED' AND locked_until < now()))
         FOR UPDATE`,
        [listingId, labels],
      );
      if (rows.length !== labels.length) throw new ConflictException('One or more seats are no longer available');
      await c.query(
        `UPDATE seats SET state = 'LOCKED', booking_id = $3,
                locked_until = now() + ($4 || ' minutes')::interval
         WHERE listing_id = $1 AND seat_label = ANY($2)`,
        [listingId, labels, bookingId, String(LOCK_TTL_MINUTES)],
      );
    });
  }

  /** Called only after payment SUCCESS. */
  async confirmSeats(c: PoolClient, bookingId: string): Promise<void> {
    await c.query(`UPDATE seats SET state='BOOKED', locked_until=NULL WHERE booking_id=$1 AND state='LOCKED'`, [bookingId]);
  }

  async releaseSeats(c: PoolClient, bookingId: string): Promise<void> {
    await c.query(`UPDATE seats SET state='AVAILABLE', booking_id=NULL, locked_until=NULL WHERE booking_id=$1`, [bookingId]);
  }
}
