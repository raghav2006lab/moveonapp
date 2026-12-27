import { normalizePhone } from '../auth/auth.service';
import { UnauthorizedException, BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';

export interface SearchParams {
  listingId?:string;
  category?: string;
  fromLat: number; fromLng: number; toLat: number; toLng: number;
  radiusKm?: number;
  startMinute?: number;
  endMinute?: number;
  date?: string;           // YYYY-MM-DD (IST)
  seats?: number;
  sort?: 'best' | 'price' | 'earliest' | 'rating' | 'detour';
  maxPrice?: number;       // paise
  minRating?: number;
  verifiedOnly?: boolean;
  limit?: number;
}

const SORT_SQL: Record<string, string> = {
  best: '(pickup_km + drop_km) * 2 + EXTRACT(EPOCH FROM (departs_at - now())) / 3600.0 * 0.05 ASC',
  price: 'price_per_seat ASC, departs_at ASC',
  earliest: 'departs_at ASC',
  rating: 'rating DESC NULLS LAST, departs_at ASC',
  detour: '(pickup_km + drop_km) ASC, departs_at ASC',
};

@Injectable()
export class SearchService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  /**
   * Returns REAL inventory only (SCHEDULED, future, category enabled in city, not blocked).
   * Demo listings are flagged isDemo so the UI can label them.
   */
  explore(userId:string|null, q:Record<string,string>) {
    if(q.category && !['CAR_POOL','TAXI','BUS','BIKE_POOL','OFFICE_COMMUTE'].includes(q.category))
      throw new BadRequestException('Invalid ride category');
    return this.inventory(userId, {
      category:q.category, date:q.date, verifiedOnly:q.verifiedOnly==='true',
      sort:q.sort==='price'||q.sort==='rating'?q.sort:'earliest',
      limit:50,
    });
  }

  async one(userId:string,listingId:string){
    if(!/^[a-f0-9-]{36}$/i.test(listingId))throw new BadRequestException('Invalid ride');
    const [ride]=await this.inventory(userId,{listingId});
    if(!ride)throw new BadRequestException('This ride is no longer available to you.');
    return ride;
  }
  search(userId: string|null, p: SearchParams) {
    return this.inventory(userId,p,p);
  }

  private async inventory(userId:string|null,p:Partial<SearchParams>,route?:SearchParams) {
    // Recheck the current allowlist even for tokens issued before preview mode.
    if (userId!==null && process.env.MOVEON_HEALTH_ONLY === 'true') {
      const phone = normalizePhone(process.env.MOVEON_OTP_TEST_PHONE);
      const driver = normalizePhone(process.env.MOVEON_UAT_DRIVER_PHONE);
      if (!phone || process.env.MOVEON_SEARCH_PREVIEW !== 'true')
        throw new UnauthorizedException('Search preview restricted');
      const allowed = driver
        ? await this.pool.query('SELECT 1 FROM users WHERE id=$1 AND phone IN ($2,$3)', [userId, phone, driver])
        : await this.pool.query('SELECT 1 FROM users WHERE id=$1 AND phone=$2', [userId, phone]);
      if (!allowed.rowCount) throw new UnauthorizedException('Search preview restricted');
    }
    if(route) for (const k of ['fromLat', 'fromLng', 'toLat', 'toLng'] as const)
      if (!Number.isFinite(p[k])) throw new BadRequestException(`${k} is required`);
    const radius = Math.min(Math.max(p.radiusKm ?? 10, 1), 50);
    const seats = Math.min(Math.max(p.seats ?? 1, 1), 10);
    const sort = Object.hasOwn(SORT_SQL,p.sort ?? 'best') ? (p.sort ?? 'best') : 'best';
    const limit = Math.min(Math.max(p.limit ?? 30, 1), 100);

    const args: unknown[] = route ? [route.fromLat,route.fromLng,route.toLat,route.toLng,userId] : [null,null,null,null,userId];
    const where: string[] = [];
    if(userId===null)where.push('verified = TRUE');
    if(p.listingId){args.push(p.listingId);where.push('id=$'+args.length)}
    if (p.category) { args.push(p.category); where.push(`category = $${args.length}::category`); }
    if (p.date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) throw new BadRequestException('date must be YYYY-MM-DD');
      args.push(p.date);
      where.push(`departs_at >= (($${args.length}::date)::timestamp AT TIME ZONE 'Asia/Kolkata') AND departs_at < ((($${args.length}::date + 1)::timestamp) AT TIME ZONE 'Asia/Kolkata')`);
    }
    if (p.startMinute !== undefined || p.endMinute !== undefined) {
      const start = p.startMinute ?? 0, end = p.endMinute ?? 1440;
      if (!p.date || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 1440 || start >= end)
        throw new BadRequestException('Choose a valid date and departure window');
      const index = args.push(start, end);
      const minutes = "(EXTRACT(HOUR FROM departs_at AT TIME ZONE 'Asia/Kolkata') * 60 + EXTRACT(MINUTE FROM departs_at AT TIME ZONE 'Asia/Kolkata'))";
      where.push(`${minutes} >= $${index - 1} AND ${minutes} < $${index}`);
    }
    if (Number.isFinite(p.maxPrice)) { args.push(p.maxPrice); where.push(`price_per_seat <= $${args.length}`); }
    if (Number.isFinite(p.minRating)) { args.push(p.minRating); where.push(`rating >= $${args.length}`); }
    if (p.verifiedOnly) where.push('verified = TRUE');
    args.push(route ? radius : null); const rIdx = args.length;
    args.push(seats); const sIdx = args.length;
    args.push(limit); const lIdx = args.length;

    const sql = `
      WITH base AS (
        SELECT l.id, l.category, l.origin_name,l.dest_name, l.departs_at, l.total_seats, l.price_per_seat,
               l.allows_full_vehicle, l.is_demo, l.preferences,
               haversine_km($1,$2,l.origin_lat,l.origin_lng) AS pickup_km,
               haversine_km($3,$4,l.dest_lat,l.dest_lng) AS drop_km,
               COALESCE(l.publisher_id, bo.owner_user_id) AS owner_id,
               CASE WHEN l.category = 'BUS'
                 THEN (SELECT count(*) FROM seats s WHERE s.listing_id=l.id AND (s.state='AVAILABLE' OR (s.state='LOCKED' AND s.locked_until < now())))::int
                 ELSE l.total_seats - COALESCE((SELECT sum(b.seats_count) FROM bookings b WHERE b.listing_id=l.id
                        AND b.booking_status IN ('REQUESTED','CONFIRMED') AND b.payment_status IN ('PENDING','SUCCESS')),0)::int
               END AS available_seats,
               l.city_id
          FROM listings l LEFT JOIN bus_operators bo ON bo.id = l.operator_id
         WHERE l.trip_status='SCHEDULED' AND l.departs_at > now()
      ), enriched AS (
        SELECT b.*,
               (SELECT round(avg(r.rating)::numeric,2)::float8 FROM reviews r JOIN bookings rb ON rb.id=r.booking_id WHERE r.reviewee_id=b.owner_id AND r.reviewer_id=rb.passenger_id) AS rating,
               EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id=b.owner_id AND ur.status='VERIFIED' AND ur.role::text =
                  CASE b.category WHEN 'CAR_POOL' THEN 'CARPOOL_PUBLISHER' WHEN 'TAXI' THEN 'TAXI_DRIVER'
                       WHEN 'BIKE_POOL' THEN 'BIKE_PUBLISHER' WHEN 'BUS' THEN 'BUS_OPERATOR' ELSE 'CARPOOL_PUBLISHER' END) AS verified
          FROM base b
         WHERE b.owner_id IS DISTINCT FROM $5
           AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blocker_id=$5 AND ub.blocked_id=b.owner_id) OR (ub.blocker_id=b.owner_id AND ub.blocked_id=$5))
           AND (b.city_id IS NULL OR EXISTS (SELECT 1 FROM city_categories cc WHERE cc.city_id=b.city_id AND cc.category=b.category AND cc.enabled))
      )
      SELECT id, category, origin_name, dest_name, departs_at, total_seats, price_per_seat, available_seats, allows_full_vehicle,
             is_demo, rating, verified, round(pickup_km::numeric,1)::float8 AS pickup_km, round(drop_km::numeric,1)::float8 AS drop_km
        FROM enriched
       WHERE ($${rIdx}::float8 IS NULL OR (pickup_km <= $${rIdx} AND drop_km <= $${rIdx})) AND available_seats >= $${sIdx}
         ${where.length ? 'AND ' + where.join(' AND ') : ''}
       ORDER BY ${SORT_SQL[sort]}
       LIMIT $${lIdx}`;
    const { rows } = await this.pool.query(sql, args);
    return rows.map((r) => ({
      listingId: r.id, category: r.category, origin: userId?r.origin_name:area(r.origin_name), destination: userId?r.dest_name:area(r.dest_name), departsAt: r.departs_at,
      pricePerSeat: Number(r.price_per_seat), totalSeats: r.total_seats, availableSeats: r.available_seats, allowsFullVehicle: r.allows_full_vehicle,
      rating: r.rating, verified: r.verified, pickupDistanceKm: userId && route ? r.pickup_km : null, dropDistanceKm: userId && route ? r.drop_km : null, isDemo: r.is_demo,
    }));
  }
}

// Guest results never include user-entered street addresses or names.
const cities:string[]=["Delhi", "Gurugram", "Noida", "Faridabad", "Sonipat", "Rohtak", "Bhiwani", "Jind", "Hisar", "Sirsa", "Panipat", "Karnal", "Kurukshetra", "Ambala", "Chandigarh", "Ludhiana", "Amritsar", "Dehradun", "Jaipur", "Agra", "Lucknow", "Ahmedabad", "Mumbai", "Pune", "Hyderabad", "Bengaluru", "Chennai", "Kolkata"];
function area(label:string){
  return cities.find(city=>label.toLowerCase().split(',').some(part=>part.trim().toLowerCase()===city.toLowerCase()))||'Meeting area';
}
