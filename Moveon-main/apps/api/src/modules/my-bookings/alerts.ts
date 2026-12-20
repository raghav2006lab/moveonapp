import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../../db/db.module";

const messages: Record<string, string> = {
  CONFIRMED: "Booking confirmed. Check MoveOn for trip details.",
  CANCELLED: "A booking was cancelled. Check MoveOn for details.",
  COMPLETED: "Trip complete. Open Profile to leave a review.",
  REMINDER: "Your ride departs in about 30 minutes.",
};
@Injectable()
export class Alerts implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(PG_POOL) private db: Pool) {}
  private timer?: NodeJS.Timeout;
  private busy = false;
  onModuleInit() {
    if (process.env.EXPO_ACCESS_TOKEN)
      this.timer = setInterval(
        () => void this.flush().catch(() => Logger.warn("Ride alerts delayed")),
        15000,
      );
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async flush() {
    if (this.busy || !process.env.EXPO_ACCESS_TOKEN) return;
    this.busy = true;
    try {
      const { rows } = await this.db.query(`WITH batch AS (
 SELECT a.id FROM ride_alerts a WHERE NOT done AND attempts<4 AND due<=now()
 ORDER BY due LIMIT 20 FOR UPDATE SKIP LOCKED)
 UPDATE ride_alerts a SET attempts=attempts+1,due=now()+interval '2 minutes'
 FROM batch WHERE a.id=batch.id RETURNING a.*`);
      for (const a of rows) {
        const devices = await this.db.query(
          `SELECT token FROM push_devices d JOIN trip_parties t ON t.id=$1
 WHERE d.user_id=$2 AND (($3='REMINDER' AND booking_status='CONFIRMED' AND departs_at>now() AND departs_at<=now()+interval '30 minutes')
 OR booking_status::text=$3) AND d.registered>now()-interval '90 days'`,
          [a.booking, a.recipient, a.kind],
        );
        try {
          if (devices.rowCount) {
            const res = await fetch("https://exp.host/--/api/v2/push/send", {
              method: "POST",
              signal: AbortSignal.timeout(8000),
              headers: {
                Authorization: "Bearer " + process.env.EXPO_ACCESS_TOKEN,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(
                devices.rows.map(({ token }) => ({
                  to: token,
                  title: "MoveOn",
                  body: messages[a.kind],
                  sound: "default",
                  channelId: "rides",
                  ttl: a.kind === "REMINDER" ? 300 : 3600,
                })),
              ),
            });
            if (!res.ok) continue;
            const tickets = (
              (await res.json()) as {
                data: { status: string; details?: { error?: string } }[];
              }
            ).data;
            if (tickets.length !== devices.rows.length) continue;
            let retry = false;
            for (const [i, t] of tickets.entries()) {
              if (t.details?.error === "DeviceNotRegistered")
                await this.db.query("DELETE FROM push_devices WHERE token=$1", [
                  devices.rows[i].token,
                ]);
              else if (t.status !== "ok") retry = true;
            }
            if (retry) continue;
          }
          await this.db.query("UPDATE ride_alerts SET done=true WHERE id=$1", [
            a.id,
          ]);
        } catch {
          Logger.warn("Could not send ride alert");
        }
      }
    } finally {
      this.busy = false;
    }
  }
}
