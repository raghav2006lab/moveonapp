import { Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

export interface JwtPayload { sub: string; roles: string[]; iat: number; exp: number }

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** Only these environments may fall back to an insecure development secret. Anything else (including NODE_ENV unset) must configure a real one. */
const DEV_ENVS = ['development', 'test'];
const KNOWN_WEAK = ['change-me', 'changeme', 'secret', 'password', 'dev-only-insecure-secret'];
const DEV_FALLBACK = 'dev-only-insecure-secret-do-not-use-anywhere-real';
let cached: string | undefined;

function secret(): string {
  if (cached) return cached;
  const s = process.env.JWT_SECRET;
  const strong = !!s && s.length >= 32 && !KNOWN_WEAK.includes(s.toLowerCase());
  if (strong) return (cached = s as string);
  if (DEV_ENVS.includes(process.env.NODE_ENV ?? '')) {
    new Logger('Auth').warn(`JWT_SECRET is missing or weak: using an insecure dev-only secret (NODE_ENV=${process.env.NODE_ENV})`);
    return (cached = DEV_FALLBACK);
  }
  throw new Error(
    'JWT_SECRET must be a random value of at least 32 characters (generate one with: openssl rand -base64 48). ' +
    'For local work set NODE_ENV=development to allow an insecure dev-only secret.',
  );
}

/** Called when the app boots so a bad configuration stops the server instead of failing request by request. */
export function assertJwtConfig(): void {
  secret();
}

export function signJwt(sub: string, roles: string[], ttlSeconds = 60 * 60 * 24 * 7): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64(JSON.stringify({ sub, roles, iat: now, exp: now + ttlSeconds }));
  const sig = createHmac('sha256', secret()).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyJwt(token: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, b, s] = parts;
  const expected = createHmac('sha256', secret()).update(`${h}.${b}`).digest();
  const given = Buffer.from(s, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(b, 'base64url').toString()) as JwtPayload;
    if (typeof p.sub !== 'string' || !Array.isArray(p.roles) || typeof p.exp !== 'number') return null;
    if (p.exp < Math.floor(Date.now() / 1000)) return null;
    return p;
  } catch { return null; }
}
