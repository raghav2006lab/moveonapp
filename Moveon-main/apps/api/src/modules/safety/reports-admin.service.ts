import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';

/**
 * Investigation workflow: RECEIVED -> EVIDENCE_COLLECTION -> INVESTIGATING -> (TEMP_RESTRICTED) -> ACTION_TAKEN / DISMISSED,
 * with a user-initiated APPEAL. No transition here bans anyone permanently; restrictions are TIME-LIMITED publishing
 * restrictions. Permanent measures need a separate, deliberate, audited process.
 */
const NEXT: Record<string, string[]> = {
  RECEIVED: ['EVIDENCE_COLLECTION', 'DISMISSED'],
  EVIDENCE_COLLECTION: ['INVESTIGATING', 'DISMISSED'],
  INVESTIGATING: ['TEMP_RESTRICTED', 'ACTION_TAKEN', 'DISMISSED'],
  TEMP_RESTRICTED: ['ACTION_TAKEN', 'DISMISSED'],
  ACTION_TAKEN: [],            // only the user can move this to APPEALED
  APPEALED: ['DISMISSED', 'ACTION_TAKEN'],
  DISMISSED: [],
};

@Injectable()
export class ReportsAdminService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  async list(status?: string) {
    const args: unknown[] = []; let w = '';
    if (status) { args.push(status); w = 'WHERE r.status = $1::report_status'; }
    const { rows } = await this.pool.query(
      `SELECT r.id, r.kind, r.status, r.details, r.subject_user_id, r.reporter_id, r.listing_id, r.created_at,
              (SELECT count(*) FROM report_events e WHERE e.report_id=r.id AND e.kind='EVIDENCE')::int AS evidence_count
         FROM reports r ${w} ORDER BY r.created_at DESC LIMIT 100`, args);
    return rows;
  }

  async detail(id: string) {
    const r = await this.pool.query(`SELECT * FROM reports WHERE id=$1`, [id]);
    if (!r.rows[0]) throw new NotFoundException('Report not found');
    const ev = await this.pool.query(`SELECT id, actor_id, kind, body, storage_key, created_at FROM report_events WHERE report_id=$1 ORDER BY id`, [id]);
    return { report: r.rows[0], events: ev.rows };
  }

  async addEvidence(adminId: string, id: string, body: { note: string; storageKey?: string }) {
    if (!body?.note || body.note.trim().length < 3) throw new BadRequestException('Evidence note required');
    const r = await this.pool.query(`SELECT status FROM reports WHERE id=$1`, [id]);
    if (!r.rows[0]) throw new NotFoundException('Report not found');
    await this.pool.query(`INSERT INTO report_events (report_id, actor_id, kind, body, storage_key) VALUES ($1,$2,'EVIDENCE',$3,$4)`, [id, adminId, body.note.trim(), body.storageKey ?? null]);
    return { added: true };
  }

  async transition(adminId: string, id: string, body: { to: string; note: string; restrictDays?: number }) {
    const to = body?.to;
    if (to === 'APPEALED') throw new BadRequestException('Only the reported user can appeal');
    if (!body?.note || body.note.trim().length < 5) throw new BadRequestException('A note explaining the decision is required');

    return withTransaction(this.pool, async (c) => {
      const q = await c.query(`SELECT status, subject_user_id FROM reports WHERE id=$1 FOR UPDATE`, [id]);
      const r = q.rows[0];
      if (!r) throw new NotFoundException('Report not found');
      if (!NEXT[r.status]?.includes(to)) throw new ConflictException(`Cannot move from ${r.status} to ${to}`);

      if (to === 'ACTION_TAKEN') {
        const ev = await c.query(`SELECT count(*)::int AS n FROM report_events WHERE report_id=$1 AND kind='EVIDENCE'`, [id]);
        if (ev.rows[0].n < 1) throw new ConflictException('Action requires at least one piece of evidence on file');
        if (body.note.trim().length < 20) throw new BadRequestException('Decision note must be at least 20 characters');
      }
      if (to === 'TEMP_RESTRICTED') {
        const days = body.restrictDays ?? 7;
        if (!Number.isInteger(days) || days < 1 || days > 14) throw new BadRequestException('Temporary restriction must be 1-14 days');
        if (!r.subject_user_id) throw new BadRequestException('Report has no subject user');
        await c.query(`UPDATE users SET restricted_until = now() + ($2 || ' days')::interval, restriction_reason=$3 WHERE id=$1`, [r.subject_user_id, String(days), `Report ${id}`]);
      }
      if (to === 'DISMISSED' && r.subject_user_id) {
        await c.query(`UPDATE users SET restricted_until=NULL, restriction_reason=NULL WHERE id=$1 AND restriction_reason=$2`, [r.subject_user_id, `Report ${id}`]);
      }
      await c.query(`UPDATE reports SET status=$2::report_status, assigned_to=$3, updated_at=now() WHERE id=$1`, [id, to, adminId]);
      await c.query(`INSERT INTO report_events (report_id, actor_id, kind, body) VALUES ($1,$2,'STATUS',$3)`, [id, adminId, `${r.status} -> ${to}: ${body.note.trim()}`]);
      await c.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id, before, after) VALUES ($1,'REPORT_TRANSITION','report',$2,$3,$4)`,
        [adminId, id, JSON.stringify({ status: r.status }), JSON.stringify({ status: to, note: body.note.trim() })]);
      return { status: to };
    });
  }
}
