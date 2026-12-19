import { createHmac, timingSafeEqual } from 'crypto';

/** Fails closed: a built-in secret is allowed only when NODE_ENV is explicitly development or test. */
function secret(): string {
  const s = process.env.TICKET_SECRET;
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') return 'dev-only-ticket-secret';
  throw new Error('TICKET_SECRET (16+ characters) must be set');
}

const sign = (bookingId: string, listingId: string) =>
  createHmac('sha256', secret()).update(`ticket:${bookingId}:${listingId}`).digest('base64url');

/** The app renders this string as a QR code. It carries no personal data. */
export const ticketToken = (bookingId: string, listingId: string) => `MOV1.${bookingId}.${sign(bookingId, listingId)}`;

export function parseTicket(token: unknown): { bookingId: string; signature: string } | null {
  if (typeof token !== 'string') return null;
  const m = /^MOV1\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/.exec(token);
  return m ? { bookingId: m[1], signature: m[2] } : null;
}

export function signatureValid(signature: string, bookingId: string, listingId: string): boolean {
  const a = Buffer.from(signature);
  const b = Buffer.from(sign(bookingId, listingId));
  return a.length === b.length && timingSafeEqual(a, b);
}
