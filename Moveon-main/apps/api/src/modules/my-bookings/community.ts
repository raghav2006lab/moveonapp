import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Post,
  UseGuards,
} from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../../db/db.module";
import { CurrentUser, JwtAuthGuard } from "../auth/guards";
import { JwtPayload } from "../auth/jwt";
import { requireUuid } from "../../common/uuid";

const enabled = () => process.env.ENABLE_REFERRALS === "true";
@Controller("community")
@UseGuards(JwtAuthGuard)
export class Community {
  constructor(@Inject(PG_POOL) private db: Pool) {}
  @Get() async profile(@CurrentUser() u: JwtPayload) {
    const rows = async (sql: string) =>
      (await this.db.query(sql, [u.sub])).rows;
    const [me] = await rows(`SELECT invite_code,
 (SELECT count(*)::int FROM invites WHERE inviter=$1 AND qualifying IS NOT NULL AND NOT reversed) earned,
 EXISTS(SELECT FROM invites WHERE friend=$1) joined FROM users WHERE id=$1`);
    const routes = await rows(`SELECT l.id,l.category,f.seats,
 json_build_object('name',origin_name,'lat',origin_lat,'lng',origin_lng) AS origin,
 json_build_object('name',dest_name,'lat',dest_lat,'lng',dest_lng) AS destination
 FROM favourites f JOIN listings l ON l.id=f.listing_id WHERE user_id=$1 ORDER BY saved_at DESC`);
    const pending =
      await rows(`SELECT t.id,origin_name,dest_name,host=$1 AS driving,coalesce(p.full_name,'Passenger') AS passenger
 FROM trip_parties t JOIN users p ON p.id=t.passenger_id WHERE $1 IN (host,passenger_id)
 AND completion_verified AND booking_status='COMPLETED' AND payment_status='SUCCESS' AND NOT t.is_demo
 AND NOT EXISTS(SELECT FROM reviews WHERE reviewer_id=$1 AND booking_id=t.id)
 ORDER BY departs_at DESC LIMIT 20`);
    const received = await rows(
      `SELECT rating,comment FROM reviews JOIN bookings ON bookings.id=booking_id WHERE reviewee_id=$1 ORDER BY completed_at DESC LIMIT 10`,
    );
    return { ...me, enabled: enabled(), routes, pending, received };
  }
  @Post("review") async review(
    @CurrentUser() u: JwtPayload,
    @Body() b: { id: string; rating: number; comment?: string },
  ) {
    requireUuid(b?.id, "Booking");
    if (
      !Number.isInteger(b.rating) ||
      b.rating < 1 ||
      b.rating > 5 ||
      typeof (b.comment ?? "") !== "string" ||
      (b.comment?.length ?? 0) > 400
    )
      throw new BadRequestException(
        "Choose 1–5 stars and up to 400 characters.",
      );
    const r = await this.db.query(
      `INSERT INTO reviews(booking_id,reviewer_id,reviewee_id,rating,comment)
 SELECT id,$1,CASE WHEN host=$1 THEN passenger_id ELSE host END,$3,$4 FROM trip_parties
 WHERE id=$2 AND $1 IN(host,passenger_id) AND passenger_id<>host AND completion_verified AND NOT is_demo
 AND booking_status='COMPLETED' AND payment_status='SUCCESS' ON CONFLICT DO NOTHING RETURNING id`,
      [u.sub, b.id, b.rating, b.comment?.trim() || null],
    );
    if (!r.rowCount)
      throw new BadRequestException("Already reviewed or ineligible trip.");
    return { ok: true };
  }
  @Post("invite") async join(
    @CurrentUser() u: JwtPayload,
    @Body() b: { code: string },
  ) {
    if (
      !enabled() ||
      typeof b?.code !== "string" ||
      !/^([A-F0-9]{12})$/i.test(b.code.trim())
    )
      throw new BadRequestException("Invalid or inactive code.");
    const r = await this.db.query(
      `INSERT INTO invites(friend,inviter)
 SELECT f.id,i.id FROM users f,users i WHERE f.id=$1 AND i.invite_code=$2 AND i.created_at<f.created_at
 AND NOT(f.flagged_duplicate OR i.flagged_duplicate OR f.is_demo OR i.is_demo)
 AND NOT EXISTS(SELECT FROM bookings WHERE passenger_id=f.id) ON CONFLICT DO NOTHING RETURNING friend`,
      [u.sub, b.code.trim().toUpperCase()],
    );
    if (!r.rowCount)
      throw new BadRequestException(
        "Use an existing friend’s code once before your first booking.",
      );
    return { ok: true };
  }
  @Post("route") async route(
    @CurrentUser() u: JwtPayload,
    @Body() b: { id: string; seats: number; remove?: boolean },
  ) {
    requireUuid(b?.id, "Listing");
    if (b.remove === true)
      await this.db.query(
        "DELETE FROM favourites WHERE user_id=$1 AND listing_id=$2",
        [u.sub, b.id],
      );
    else {
      if (!Number.isInteger(b.seats) || b.seats < 1 || b.seats > 100)
        throw new BadRequestException("Invalid seats");
      const r = await this.db.query(
        `INSERT INTO favourites(user_id,listing_id,seats) SELECT $1,id,$3 FROM listings WHERE id=$2 AND NOT is_demo
 ON CONFLICT(user_id,listing_id) DO UPDATE SET seats=excluded.seats,saved_at=now() RETURNING listing_id`,
        [u.sub, b.id, b.seats],
      );
      if (!r.rowCount) throw new BadRequestException("Ride unavailable");
    }
    return { ok: true };
  }
  @Post("device") async register(
    @CurrentUser() u: JwtPayload,
    @Body() b: { token: string; remove?: boolean },
  ) {
    if (
      typeof b?.token !== "string" ||
      !/^Expo(nent)?PushToken\[[\w-]{5,200}\]$/.test(b.token)
    )
      throw new BadRequestException("Invalid device");
    await this.db.query(
      b.remove === true
        ? "DELETE FROM push_devices WHERE user_id=$1 AND token=$2"
        : "INSERT INTO push_devices(user_id,token) VALUES($1,$2) ON CONFLICT(token) DO UPDATE SET user_id=$1,registered=now()",
      [u.sub, b.token],
    );
    return { ok: true };
  }
}
