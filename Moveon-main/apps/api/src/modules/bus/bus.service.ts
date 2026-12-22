import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';

export interface Cell { label: string; deck: 1 | 2; row: number; col: number; kind: 'SEAT' | 'SLEEPER' }

function validCells(cells: unknown): Cell[] {
  if (!Array.isArray(cells) || cells.length < 1 || cells.length > 60) throw new BadRequestException('A layout needs 1 to 60 seats');
  const labels = new Set<string>();
  const spots = new Set<string>();
  return cells.map((x: any) => {
    const ok = typeof x?.label === 'string' && /^[A-Z0-9]{1,4}$/.test(x.label) && (x.deck === 1 || x.deck === 2) &&
      Number.isInteger(x.row) && x.row >= 1 && x.row <= 30 && Number.isInteger(x.col) && x.col >= 1 && x.col <= 6 &&
      (x.kind === 'SEAT' || x.kind === 'SLEEPER');
    if (!ok) throw new BadRequestException('Each seat needs label, deck (1-2), row (1-30), col (1-6) and kind');
    const spot = `${x.deck}:${x.row}:${x.col}`;
    if (labels.has(x.label) || spots.has(spot)) throw new BadRequestException('Seat labels and positions must be unique');
    labels.add(x.label);
    spots.add(spot);
    return { label: x.label, deck: x.deck, row: x.row, col: x.col, kind: x.kind };
  });
}

@Injectable()
export class BusService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  private async ownOperator(userId: string, operatorId: string) {
    const q = await this.pool.query(`SELECT 1 FROM bus_operators WHERE id=$1 AND owner_user_id=$2 AND status='VERIFIED'`, [operatorId, userId]);
    if (!q.rowCount) throw new ForbiddenException('Operator not verified or not yours');
  }

  /** Ownership is read from the database, never from the login token. */
  async ownListing(db: Pool | PoolClient, userId: string, listingId: string) {
    const q = await db.query(
      `SELECT l.id, l.operator_id, l.departs_at, l.trip_status FROM listings l JOIN bus_operators o ON o.id=l.operator_id
        WHERE l.id=$1 AND l.category='BUS' AND o.owner_user_id=$2 AND o.status='VERIFIED'`, [listingId, userId]);
    if (!q.rows[0]) throw new ForbiddenException('Not your bus listing');
    return q.rows[0];
  }

  async createLayout(userId: string, operatorId: string, body: { name?: string; cells?: unknown }) {
    await this.ownOperator(userId, operatorId);
    const name = String(body?.name ?? '').trim();
    if (name.length < 2 || name.length > 60) throw new BadRequestException('Layout name must be 2 to 60 characters');
    const cells = validCells(body.cells);
    const q = await this.pool.query(`INSERT INTO bus_layouts (operator_id, name, cells) VALUES ($1,$2,$3) RETURNING id`,
      [operatorId, name, JSON.stringify(cells)]);
    return { layoutId: q.rows[0].id, seatLabels: cells.map((c) => c.label) };
  }

  async listLayouts(userId: string, operatorId: string) {
    await this.ownOperator(userId, operatorId);
    const q = await this.pool.query(`SELECT id, name, cells FROM bus_layouts WHERE operator_id=$1 ORDER BY name`, [operatorId]);
    return q.rows;
  }

  /** The layout's labels must match the listing's seats exactly. */
  async attachLayout(userId: string, listingId: string, layoutId: string) {
    const l = await this.ownListing(this.pool, userId, listingId);
    const lay = await this.pool.query(`SELECT cells FROM bus_layouts WHERE id::text=$1 AND operator_id=$2`, [String(layoutId), l.operator_id]);
    if (!lay.rows[0]) throw new NotFoundException('Layout not found');
    const seats = await this.pool.query(`SELECT seat_label FROM seats WHERE listing_id=$1`, [listingId]);
    const labels = new Set<string>((lay.rows[0].cells as Cell[]).map((c) => c.label));
    if (labels.size !== seats.rowCount || seats.rows.some((s) => !labels.has(s.seat_label)))
      throw new ConflictException('Layout seat labels do not match this listing');
    await this.pool.query(`UPDATE listings SET layout_id=$2 WHERE id=$1`, [listingId, layoutId]);
    return { attached: true };
  }

  /** Passenger seat map. Never exposes who holds a seat. */
  async seatMap(listingId: string) {
    const l = await this.pool.query(
      `SELECT b.cells FROM listings l LEFT JOIN bus_layouts b ON b.id=l.layout_id WHERE l.id=$1 AND l.category='BUS'`, [listingId]);
    if (!l.rows[0]) throw new NotFoundException('Bus listing not found');
    const s = await this.pool.query(
      `SELECT seat_label AS label,
              CASE WHEN state='AVAILABLE' OR (state='LOCKED' AND locked_until < now()) THEN 'AVAILABLE'
                   WHEN state='BOOKED' THEN 'BOOKED' ELSE 'UNAVAILABLE' END AS state
         FROM seats WHERE listing_id=$1 ORDER BY seat_label`, [listingId]);
    return { layout: l.rows[0].cells ?? null, seats: s.rows };
  }

  /** Operator takes free seats off sale, or puts blocked seats back. Booked or locked seats cannot be touched. */
  async blockSeats(userId: string, listingId: string, body: { labels?: unknown; blocked?: unknown }) {
    const labels = body?.labels;
    if (!Array.isArray(labels) || !labels.length || labels.some((x) => typeof x !== 'string') || new Set(labels).size !== labels.length)
      throw new BadRequestException('labels must be a list of unique seat labels');
    if (typeof body.blocked !== 'boolean') throw new BadRequestException('blocked must be true or false');
    const blocked = body.blocked;
    return withTransaction(this.pool, async (c) => {
      await this.ownListing(c, userId, listingId);
      const from = blocked ? `(state='AVAILABLE' OR (state='LOCKED' AND locked_until < now()))` : `state='UNAVAILABLE'`;
      const u = await c.query(
        `UPDATE seats SET state=$3::seat_state, booking_id=NULL, locked_until=NULL
          WHERE listing_id=$1 AND seat_label = ANY($2) AND ${from}`,
        [listingId, labels, blocked ? 'UNAVAILABLE' : 'AVAILABLE']);
      if (u.rowCount !== labels.length) throw new ConflictException('Some seats cannot be changed');
      await c.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id, after) VALUES ($1,'BUS_SEATS_CHANGED','listing',$2,$3)`,
        [userId, listingId, JSON.stringify({ labels, blocked })]);
      return { updated: u.rowCount };
    });
  }

  async manifest(userId: string, listingId: string) {
    await this.ownListing(this.pool, userId, listingId);
    const q = await this.pool.query(
      `SELECT b.id AS "bookingId", COALESCE(u.full_name,'Passenger') AS name, b.seats_count AS "seatCount",
              ARRAY(SELECT s.seat_label FROM seats s WHERE s.listing_id=b.listing_id AND s.booking_id=b.id AND s.state='BOOKED' ORDER BY 1) AS seats,
              (b.pickup_verified_at IS NOT NULL) AS boarded
         FROM bookings b JOIN users u ON u.id=b.passenger_id
        WHERE b.listing_id=$1 AND b.payment_status IN ('SUCCESS','PENDING') AND b.booking_status IN ('CONFIRMED','COMPLETED')
        ORDER BY name`, [listingId]);
    // A paid booking with fewer held seats than bought needs the operator's attention before boarding.
    return q.rows.map((r) => ({ ...r, seatProblem: r.seats.length !== r.seatCount }));
  }
}
