import { ForbiddenException } from '@nestjs/common';
import type { PoolClient } from 'pg';

export function completeProfile(row?: { full_name?: string; email?: string; phone?: string }) {
  return (
    !!row?.phone &&
    (row.full_name?.trim().length ?? 0) >= 2 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(row.email ?? '')
  );
}
export async function requireProfile(c: PoolClient, id: string) {
  const result = await c.query('SELECT full_name,email,phone FROM users WHERE id=$1', [id]);
  if (!completeProfile(result.rows[0]))
    throw new ForbiddenException('Save your name and email before continuing.');
}
export const photoSubmitted = `COALESCE((SELECT d.status IN ('PENDING','VERIFIED') FROM documents d
 WHERE d.user_id=vehicles.owner_id AND d.vehicle_id=vehicles.id AND d.doc_type='VEHICLE_PHOTO'
 ORDER BY d.created_at DESC LIMIT 1),false)`;

// Latest submission takes precedence over an earlier approval.
export const driverChecks = `
 (SELECT status IN ('VERIFIED','PENDING') FROM documents WHERE user_id=vehicles.owner_id AND vehicle_id IS NULL
  AND doc_type='DRIVER_PHOTO' ORDER BY created_at DESC LIMIT 1) AS portrait,
 (SELECT CASE WHEN expires_on IS NULL OR expires_on<CURRENT_DATE THEN 'EXPIRED' ELSE status::text END
  FROM documents WHERE user_id=vehicles.owner_id AND vehicle_id IS NULL AND doc_type='LICENCE'
  ORDER BY created_at DESC LIMIT 1) AS licence`;
