import { NotFoundException } from '@nestjs/common';

const RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (s: unknown): s is string => typeof s === 'string' && RE.test(s);

/** A malformed id is simply "not found" (never a 500 from the database). */
export function requireUuid(s: unknown, what = 'Resource'): string {
  if (!isUuid(s)) throw new NotFoundException(`${what} not found`);
  return s;
}
