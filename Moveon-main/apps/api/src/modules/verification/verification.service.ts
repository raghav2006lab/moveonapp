import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { STORAGE_PROVIDER, StorageProvider } from './storage.provider';

export const USER_DOCS = ['ID', 'LICENCE', 'BUSINESS_REG'] as const;
export const VEHICLE_DOCS = ['RC', 'INSURANCE', 'PERMIT'] as const;
const NEEDS_EXPIRY = ['LICENCE', 'INSURANCE', 'PERMIT'];
const PUBLISHER_ROLES = ['CARPOOL_PUBLISHER', 'TAXI_DRIVER', 'BIKE_PUBLISHER'] as const;
const ALLOWED_TYPES: Record<string, number> = { 'image/jpeg': 8e6, 'image/png': 8e6, 'application/pdf': 8e6 };

const today = () => new Date().toISOString().slice(0, 10);
const REG_RE = /^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{4}$/;
const BH_RE = /^\d{2}BH\d{4}[A-Z]{1,2}$/;

interface Doc { id: string; doc_type: string; status: string; expires_on: string | null; created_at: Date }
/** Latest document per type wins (a re-upload supersedes an older rejected/expired one). */
const latestPerType = (docs: Doc[]) => {
  const m = new Map<string, Doc>();
  for (const d of [...docs].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))) m.set(d.doc_type, d);
  return m;
};
const good = (d?: Doc) => !!d && d.status === 'VERIFIED' && (!d.expires_on || d.expires_on >= today());
const rollup = (required: string[], m: Map<string, Doc>): string => {
  if (required.every((t) => good(m.get(t)))) return 'VERIFIED';
  const all = [...m.values()];
  if (all.some((d) => d.status === 'REJECTED')) return 'REJECTED';
  if (all.some((d) => d.status === 'EXPIRED' || (d.status === 'VERIFIED' && d.expires_on && d.expires_on < today()))) return 'EXPIRED';
  return all.length ? 'PENDING' : 'NOT_SUBMITTED';
};

const vehicleMatches = (role: string, v: { is_commercial: boolean; vehicle_type: string }) =>
  role === 'TAXI_DRIVER' ? v.is_commercial : role === 'BIKE_PUBLISHER' ? !v.is_commercial && v.vehicle_type === 'BIKE' : !v.is_commercial && v.vehicle_type !== 'BIKE';

@Injectable()
export class VerificationService {
  constructor(@Inject(PG_POOL) private pool: Pool, @Inject(STORAGE_PROVIDER) private storage: StorageProvider) {}

  // ---------- vehicles ----------
  async addVehicle(userId: string, b: { vehicleType: string; registrationNumber: string; isCommercial?: boolean; seats: number }) {
    const reg = String(b?.registrationNumber ?? '').toUpperCase().replace(/[\s-]/g, '');
    if (!REG_RE.test(reg) && !BH_RE.test(reg)) throw new BadRequestException('Enter a valid registration number');
    if (!['CAR', 'SUV', 'VAN', 'MINIBUS', 'BIKE', 'AUTO','MINI_TRUCK'].includes(b?.vehicleType)) throw new BadRequestException('Unknown vehicle type');
    if(b.isCommercial && (await this.pool.query('SELECT 1 FROM users WHERE id=$1 AND flagged_duplicate',[userId])).rowCount)
      throw new ForbiddenException('Duplicate account review required before commercial registration');
    if (!Number.isInteger(b.seats) || b.seats < 2 || b.seats > 20) throw new BadRequestException('Seats must be 2-20 including the driver');
    if(b.vehicleType==='MINI_TRUCK' && !b.isCommercial) throw new BadRequestException('Commercial registration required');
    if(b.vehicleType==='AUTO' && (!b.isCommercial||b.seats>4)) throw new BadRequestException('Auto requires commercial registration and at most 4 seats');
    if (b.vehicleType === 'BIKE' && (b.isCommercial || b.seats !== 2)) throw new BadRequestException('A bike has 2 seats and cannot be listed as commercial here');
    const r = await this.pool.query(
      `INSERT INTO vehicles (owner_id, vehicle_type, registration_number, is_commercial, seats) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (registration_number) DO NOTHING RETURNING id`, [userId, b.vehicleType, reg, !!b.isCommercial, b.seats]);
    if (!r.rowCount) throw new ConflictException('This vehicle is already registered');
    return { vehicleId: r.rows[0].id, status: 'NOT_SUBMITTED' };
  }

  async listVehicles(userId: string) {
    const { rows } = await this.pool.query(`SELECT id, vehicle_type, registration_number, is_commercial, seats, status FROM vehicles WHERE owner_id=$1 ORDER BY registration_number`, [userId]);
    return rows;
  }

  // ---------- documents ----------
  async presign(userId: string, b: { docType: string; contentType: string }) {
    if (![...USER_DOCS, ...VEHICLE_DOCS].includes(b?.docType as any)) throw new BadRequestException('Unknown document type');
    const max = ALLOWED_TYPES[b?.contentType];
    if (!max) throw new BadRequestException('Upload a JPG, PNG or PDF (max 8 MB)');
    const key = `docs/${userId}/${randomUUID()}`;
    const u = await this.storage.presignUpload({ key, contentType: b.contentType, maxBytes: max });
    return { storageKey: key, ...u, maxBytes: max };
  }

  async submitDocument(userId: string, b: { docType: string; vehicleId?: string; storageKey: string; expiresOn?: string }) {
    const isVehicleDoc = (VEHICLE_DOCS as readonly string[]).includes(b?.docType);
    if (!isVehicleDoc && !(USER_DOCS as readonly string[]).includes(b?.docType)) throw new BadRequestException('Unknown document type');
    if (!b.storageKey?.startsWith(`docs/${userId}/`)) throw new ForbiddenException('Invalid upload reference');
    await this.storage.check?.(b.storageKey, ALLOWED_TYPES);
    if (isVehicleDoc !== !!b.vehicleId) throw new BadRequestException(isVehicleDoc ? 'vehicleId is required for vehicle documents' : 'vehicleId must not be set for personal documents');
    if (NEEDS_EXPIRY.includes(b.docType)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.expiresOn ?? '') || b.expiresOn! <= today()) throw new BadRequestException('Provide a future expiry date (YYYY-MM-DD)');
    }
    return withTransaction(this.pool, async (c) => {
      if (b.vehicleId) {
        const v = await c.query(`SELECT 1 FROM vehicles WHERE id=$1 AND owner_id=$2`, [b.vehicleId, userId]);
        if (!v.rowCount) throw new NotFoundException('Vehicle not found');
      }
      const pend = await c.query(`SELECT count(*)::int AS n FROM documents WHERE user_id=$1 AND status='PENDING'`, [userId]);
      if (pend.rows[0].n >= 30) throw new ConflictException('Too many documents awaiting review');
      const d = await c.query(
        `INSERT INTO documents (user_id, vehicle_id, doc_type, storage_key, expires_on) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [userId, b.vehicleId ?? null, b.docType, b.storageKey, b.expiresOn ?? null]);
      await this.recomputeUser(c, userId);
      return { documentId: d.rows[0].id, status: 'PENDING' };
    });
  }

  // ---------- roles ----------
  async requestRole(userId: string, role: string) {
    if (!(PUBLISHER_ROLES as readonly string[]).includes(role)) throw new BadRequestException('This role cannot be requested');
    return withTransaction(this.pool, async (c) => {
      if(role==='TAXI_DRIVER' && (await c.query('SELECT 1 FROM users WHERE id=$1 AND flagged_duplicate',[userId])).rowCount)
        throw new ForbiddenException('Account review required before driver approval');
      await c.query(`INSERT INTO user_roles (user_id, role, status) VALUES ($1,$2,'NOT_SUBMITTED') ON CONFLICT DO NOTHING`, [userId, role]);
      await this.recomputeUser(c, userId);
      const r = await c.query(`SELECT status FROM user_roles WHERE user_id=$1 AND role=$2`, [userId, role]);
      return { role, status: r.rows[0].status, requirements: this.requirements(role) };
    });
  }

  requirements(role: string) {
    return { personal: ['ID', 'LICENCE'], vehicle: ['RC', 'INSURANCE', ...(role === 'TAXI_DRIVER' ? ['PERMIT'] : [])] };
  }

  async status(userId: string) {
    const roles = await this.pool.query(`SELECT role, status FROM user_roles WHERE user_id=$1`, [userId]);
    const docs = await this.pool.query(
      `SELECT d.id, d.doc_type, d.status, to_char(d.expires_on,'YYYY-MM-DD') AS expires_on, d.reject_reason, d.vehicle_id, d.created_at
         FROM documents d WHERE d.user_id=$1 ORDER BY d.created_at DESC`, [userId]);
    return {
      roles: roles.rows.map((r) => ({ ...r, requirements: PUBLISHER_ROLES.includes(r.role) ? this.requirements(r.role) : undefined })),
      documents: docs.rows,
      notice: 'Verification confirms we reviewed your documents. It is not a legal approval or permit, which you must hold separately.',
    };
  }

  // ---------- bus operators (manual onboarding) ----------
  async applyOperator(userId: string, b: { companyName: string }) {
    const name = String(b?.companyName ?? '').trim();
    if (name.length < 2 || name.length > 120) throw new BadRequestException('Company name required');
    return withTransaction(this.pool, async (c) => {
      const o = await c.query(`INSERT INTO bus_operators (owner_user_id, company_name) VALUES ($1,$2) RETURNING id`, [userId, name]);
      await c.query(`INSERT INTO user_roles (user_id, role, status) VALUES ($1,'BUS_OPERATOR','PENDING') ON CONFLICT (user_id, role) DO UPDATE SET status='PENDING' WHERE user_roles.status <> 'VERIFIED'`, [userId]);
      return { operatorId: o.rows[0].id, status: 'PENDING' };
    });
  }

  // ---------- recompute (shared with admin decisions) ----------
  async recomputeUser(c: PoolClient, userId: string) {
    const veh = await c.query(`SELECT id, vehicle_type, is_commercial FROM vehicles WHERE owner_id=$1`, [userId]);
    const verifiedVehicles: typeof veh.rows = [];
    for (const v of veh.rows) {
      const docs = await c.query(`SELECT id, doc_type, status, to_char(expires_on,'YYYY-MM-DD') AS expires_on, created_at FROM documents WHERE vehicle_id=$1`, [v.id]);
      const status = rollup(['RC', 'INSURANCE', ...(v.is_commercial ? ['PERMIT'] : [])], latestPerType(docs.rows));
      await c.query(`UPDATE vehicles SET status=$2 WHERE id=$1`, [v.id, status]);
      if (status === 'VERIFIED') verifiedVehicles.push(v);
    }
    const ud = await c.query(`SELECT id, doc_type, status, to_char(expires_on,'YYYY-MM-DD') AS expires_on, created_at FROM documents WHERE user_id=$1 AND vehicle_id IS NULL AND doc_type IN ('ID','LICENCE')`, [userId]);
    const personal = latestPerType(ud.rows);
    const personalStatus = rollup(['ID', 'LICENCE'], personal);
    const roles = await c.query(`SELECT role FROM user_roles WHERE user_id=$1 AND role IN ($2,$3,$4)`, [userId, ...PUBLISHER_ROLES]);
    for (const { role } of roles.rows) {
      const hasVehicle = verifiedVehicles.some((v) => vehicleMatches(role, v));
      let status = personalStatus === 'VERIFIED' && hasVehicle ? 'VERIFIED' : personalStatus === 'VERIFIED' ? 'PENDING' : personalStatus;
      if (status === 'PENDING' && personalStatus === 'VERIFIED' && !veh.rows.some((v) => vehicleMatches(role, v))) status = 'NOT_SUBMITTED';
      if(role==='TAXI_DRIVER' && status==='VERIFIED' && (await c.query('SELECT 1 FROM users WHERE id=$1 AND flagged_duplicate',[userId])).rowCount)
        status='PENDING';
      await c.query(`UPDATE user_roles SET status=$3::verification_status, granted_at = CASE WHEN $3::verification_status='VERIFIED' AND granted_at IS NULL THEN now() ELSE granted_at END WHERE user_id=$1 AND role=$2`, [userId, role, status]);
    }
  }
}
