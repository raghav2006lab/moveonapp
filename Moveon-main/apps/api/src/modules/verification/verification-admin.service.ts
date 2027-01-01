import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { VerificationService } from './verification.service';
import { STORAGE_PROVIDER, StorageProvider } from './storage.provider';

const NEEDS_EXPIRY = ['LICENCE', 'INSURANCE', 'PERMIT'];
const today = () => new Date().toISOString().slice(0, 10);

@Injectable()
export class VerificationAdminService {
  constructor(@Inject(PG_POOL) private pool: Pool, private v: VerificationService, @Inject(STORAGE_PROVIDER) private storage: StorageProvider) {}

  async queue() {
    const { rows } = await this.pool.query(
      `SELECT d.id, d.doc_type, d.user_id, d.vehicle_id, u.full_name, v.registration_number,v.make,v.model,v.colour,v.body_style, to_char(d.expires_on,'YYYY-MM-DD') AS expires_on, d.storage_key, d.created_at
         FROM documents d JOIN users u ON u.id=d.user_id LEFT JOIN vehicles v ON v.id=d.vehicle_id WHERE d.status='PENDING' ORDER BY d.created_at ASC LIMIT 100`);
    return Promise.all(rows.map(async (r) => ({ ...r, storage_key: undefined, viewUrl: await this.storage.presignDownload(r.storage_key) })));
  }

  async decide(reviewerId: string, docId: string, b: { decision: 'VERIFIED' | 'REJECTED'; reason?: string; expiresOn?: string }) {
    if (!['VERIFIED', 'REJECTED'].includes(b?.decision)) throw new BadRequestException('decision must be VERIFIED or REJECTED');
    if (b.decision === 'REJECTED' && (b.reason ?? '').trim().length < 5) throw new BadRequestException('A clear rejection reason is required so the user can fix it');
    return withTransaction(this.pool, async (c) => {
      const q = await c.query(`SELECT id, user_id, doc_type, status, to_char(expires_on,'YYYY-MM-DD') AS expires_on FROM documents WHERE id=$1 FOR UPDATE`, [docId]);
      const d = q.rows[0];
      if (!d) throw new NotFoundException('Document not found');
      if (d.user_id === reviewerId) throw new ForbiddenException('You cannot review your own documents');
      if (d.status !== 'PENDING') throw new ConflictException('Document already reviewed');
      let exp: string | null = d.expires_on;
      if (b.decision === 'VERIFIED' && NEEDS_EXPIRY.includes(d.doc_type)) {
        exp = b.expiresOn ?? d.expires_on;
        if (!exp || !/^\d{4}-\d{2}-\d{2}$/.test(exp) || exp <= today()) throw new BadRequestException('A valid future expiry date is required to verify this document');
      }
      await c.query(`UPDATE documents SET status=$2, reviewed_by=$3, reject_reason=$4, expires_on=$5 WHERE id=$1`,
        [docId, b.decision, reviewerId, b.decision === 'REJECTED' ? b.reason!.trim() : null, exp]);
      await this.v.recomputeUser(c, d.user_id);
      await c.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'VERIFICATION',$2,$3)`,
        [d.user_id, b.decision === 'VERIFIED' ? 'Document verified' : 'Document needs attention',
         b.decision === 'VERIFIED' ? `Your ${d.doc_type} was verified.` : `Your ${d.doc_type} was rejected: ${b.reason!.trim()}`]);
      await c.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id, after) VALUES ($1,'DOCUMENT_REVIEWED','document',$2,$3)`,
        [reviewerId, docId, JSON.stringify({ decision: b.decision, reason: b.reason ?? null })]);
      return { documentId: docId, status: b.decision };
    });
  }

  /** Manual bus operator onboarding decision. */
  async decideOperator(reviewerId: string, operatorId: string, b: { decision: 'VERIFIED' | 'REJECTED'; reason?: string }) {
    if (!['VERIFIED', 'REJECTED'].includes(b?.decision)) throw new BadRequestException('decision must be VERIFIED or REJECTED');
    if (b.decision === 'REJECTED' && (b.reason ?? '').trim().length < 5) throw new BadRequestException('Rejection reason required');
    return withTransaction(this.pool, async (c) => {
      const q = await c.query(`SELECT owner_user_id, status FROM bus_operators WHERE id=$1 FOR UPDATE`, [operatorId]);
      const o = q.rows[0];
      if (!o) throw new NotFoundException('Operator not found');
      if (o.owner_user_id === reviewerId) throw new ForbiddenException('You cannot review your own application');
      await c.query(`UPDATE bus_operators SET status=$2::verification_status WHERE id=$1`, [operatorId, b.decision]);
      // Every parameter is used: the earlier version passed an unused $2, which Postgres rejects.
      await c.query(
        `UPDATE user_roles SET status=$2::verification_status,
                granted_at = CASE WHEN $2::text='VERIFIED' THEN now() ELSE granted_at END
          WHERE user_id=$1 AND role='BUS_OPERATOR'`, [o.owner_user_id, b.decision]);
      await c.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'VERIFICATION',$2,$3)`,
        [o.owner_user_id, b.decision === 'VERIFIED' ? 'Bus operator approved' : 'Bus operator application needs attention',
         b.decision === 'VERIFIED' ? 'You can now manage buses and seat layouts.' : `Your application was not approved: ${b.reason!.trim()}`]);
      await c.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id, after) VALUES ($1,'OPERATOR_REVIEWED','bus_operator',$2,$3)`, [reviewerId, operatorId, JSON.stringify(b)]);
      return { operatorId, status: b.decision };
    });
  }

  /** Daily job: VERIFIED documents past expiry become EXPIRED, which downgrades vehicles/roles and blocks new listings. */
  async expireDocuments(): Promise<number> {
    return withTransaction(this.pool, async (c) => {
      const r = await c.query(`UPDATE documents SET status='EXPIRED' WHERE status='VERIFIED' AND expires_on < current_date RETURNING user_id`);
      for (const uid of new Set(r.rows.map((x) => x.user_id as string))) {
        await this.v.recomputeUser(c, uid);
        await c.query(`INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'VERIFICATION','Document expired','A document has expired. Upload a new one to keep publishing.')`, [uid]);
      }
      return r.rowCount ?? 0;
    });
  }
}
