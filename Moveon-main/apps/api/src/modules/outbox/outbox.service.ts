import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { EMAIL_SENDER, OutboxSender, PUSH_SENDER, SMS_SENDER, SendResult } from './senders';

const BATCH = 20;
const MAX_ATTEMPTS = 5;

export interface RunSummary { claimed: number; sent: number; retried: number; failed: number; waitingForProvider: number; expired: number }

/**
 * Sends queued SMS / email / push messages. Delivery is at-least-once: if the server stops after a provider accepted
 * a message but before it was marked SENT, the message can go out again after its 2-minute lock ends.
 */
@Injectable()
export class OutboxService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Outbox');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(PG_POOL) private pool: Pool,
    @Inject(SMS_SENDER) private sms: OutboxSender,
    @Inject(EMAIL_SENDER) private email: OutboxSender,
    @Inject(PUSH_SENDER) private push: OutboxSender,
  ) {}

  /** The timer starts only when OUTBOX_WORKER=on, so tests and one-off scripts never send by accident. */
  onModuleInit() {
    if (process.env.OUTBOX_WORKER !== 'on') return;
    const every = Math.max(5000, Number(process.env.OUTBOX_INTERVAL_MS ?? 15000) || 15000);
    this.timer = setInterval(() => { this.runOnce().catch((e) => this.log.error(`run failed: ${e?.message ?? e}`)); }, every);
    this.timer.unref();
    this.log.log(`Outbox worker on, every ${every} ms`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private senderFor(channel: string): OutboxSender {
    return channel === 'SMS' ? this.sms : channel === 'EMAIL' ? this.email : this.push;
  }

  async runOnce(): Promise<RunSummary> {
    const s: RunSummary = { claimed: 0, sent: 0, retried: 0, failed: 0, waitingForProvider: 0, expired: 0 };
    if (this.running) return s; // never two runs at once in one process
    this.running = true;
    try {
      const ex = await this.pool.query(
        `UPDATE outbox_messages SET status='FAILED', last_error='expired before it could be sent', locked_until=NULL
          WHERE status='PENDING' AND expires_at <= now()`);
      s.expired = ex.rowCount ?? 0;

      // Claim a batch. Other workers skip rows that are locked here.
      const claimed = await this.pool.query(
        `UPDATE outbox_messages SET locked_until = now() + interval '2 minutes', attempts = attempts + 1
          WHERE id IN (SELECT id FROM outbox_messages
                        WHERE status='PENDING' AND next_attempt_at <= now() AND expires_at > now()
                          AND (locked_until IS NULL OR locked_until < now())
                        ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
        RETURNING id, channel, to_address, body, attempts`, [BATCH]);
      s.claimed = claimed.rowCount ?? 0;

      for (const m of claimed.rows) {
        let result: SendResult;
        let error: string | null = null;
        try {
          result = await this.senderFor(m.channel).send(m.to_address, m.body);
        } catch (e: any) {
          result = 'RETRY';
          error = String(e?.message ?? e).slice(0, 200);
        }
        if (result === 'SENT') {
          await this.pool.query(`UPDATE outbox_messages SET status='SENT', sent_at=now(), locked_until=NULL, last_error=NULL WHERE id=$1`, [m.id]);
          s.sent++;
        } else if (result === 'FAILED') {
          await this.pool.query(`UPDATE outbox_messages SET status='FAILED', locked_until=NULL, last_error=$2 WHERE id=$1`, [m.id, error ?? 'rejected by provider']);
          s.failed++;
        } else if (result === 'NOT_CONFIGURED') {
          // Not the message's fault: give the attempt back and look again in a minute.
          await this.pool.query(
            `UPDATE outbox_messages SET attempts = attempts - 1, locked_until=NULL, next_attempt_at = now() + interval '1 minute', last_error='no sender configured for this channel' WHERE id=$1`, [m.id]);
          s.waitingForProvider++;
        } else if (m.attempts >= MAX_ATTEMPTS) {
          await this.pool.query(`UPDATE outbox_messages SET status='FAILED', locked_until=NULL, last_error=$2 WHERE id=$1`, [m.id, error ?? 'gave up after repeated failures']);
          s.failed++;
        } else {
          await this.pool.query(
            `UPDATE outbox_messages SET locked_until=NULL, next_attempt_at = now() + ($2 || ' minutes')::interval, last_error=$3 WHERE id=$1`,
            [m.id, String(2 ** m.attempts), error]);
          s.retried++;
        }
      }
      return s;
    } finally {
      this.running = false;
    }
  }

  async stats() {
    const q = await this.pool.query(`SELECT channel, status, count(*)::int AS n FROM outbox_messages GROUP BY channel, status ORDER BY channel, status`);
    return q.rows;
  }
}
