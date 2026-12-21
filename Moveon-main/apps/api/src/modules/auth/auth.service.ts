import { startVerify, checkVerify } from './verify';
import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Pool } from 'pg';
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { PG_POOL } from '../../db/db.module';
import { signJwt } from './jwt';
import { SMS_PROVIDER, SmsProvider } from './sms.provider';

const OTP_TTL_MIN = 5;
const MAX_ATTEMPTS_PER_CODE = 5;
const MAX_ATTEMPTS_PER_PHONE_HOUR = 10;   // across all codes, so asking for fresh codes does not reset the guess budget
const MAX_REQUESTS_PER_PHONE_HOUR = 5;
const RESEND_COOLDOWN_S = 30;
const MAX_REQUESTS_PER_IP_HOUR = Number(process.env.OTP_MAX_PER_IP_HOUR ?? 30);

const hash = (phone: string, code: string) => createHash('sha256').update(`${phone}:${code}`).digest('hex');

/**
 * One canonical form per real phone number, so "9876543210", "+919876543210" and "91 98765-43210" are the SAME account.
 * (Different spellings used to create separate accounts, which also meant a second "first ride" cashback.)
 * A bare 10-digit number starting 6-9 is treated as an Indian mobile number.
 */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let d = raw.replace(/[\s\-().]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  if (!/^\d+$/.test(d)) return null;
  if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d;
  else if (d.length === 11 && d.startsWith('0') && /^[6-9]/.test(d.slice(1))) d = '91' + d.slice(1);
  if (d.length < 11 || d.length > 15 || d.startsWith('0')) return null;
  return '+' + d;
}

/** Private/loopback addresses mean we are behind a proxy and cannot see the real client: skip the per-IP limit rather than lock everyone out. */
export function isPrivateIp(ip: string): boolean {
  const v = ip.replace(/^::ffff:/i, '');
  return v === '::1' || /^127\./.test(v) || /^10\./.test(v) || /^192\.168\./.test(v) || /^172\.(1[6-9]|2\d|3[01])\./.test(v) ||
    /^169\.254\./.test(v) || /^f[cd][0-9a-f]{2}:/i.test(v) || /^fe80:/i.test(v);
}

const tooMany = (msg: string) => new HttpException(msg, HttpStatus.TOO_MANY_REQUESTS);

@Injectable()
export class AuthService {
  constructor(@Inject(PG_POOL) private pool: Pool, @Inject(SMS_PROVIDER) private sms: SmsProvider) {}

  private checkPreview(phone:string) {
    if (process.env.MOVEON_HEALTH_ONLY === 'true' &&
        (phone !== normalizePhone(process.env.MOVEON_OTP_TEST_PHONE) || !process.env.TWILIO_VERIFY_SERVICE_SID))
      throw new UnauthorizedException('This number is not enabled for testing');
  }

  async requestOtp(phoneRaw: string, ip: string | null = null) {
    const phone = normalizePhone(phoneRaw);
    if (!phone) throw new BadRequestException('Invalid phone number');

    this.checkPreview(phone);
    const p = await this.pool.query(
      `SELECT count(*)::int AS hour_n, count(*) FILTER (WHERE created_at > now() - ($2 || ' seconds')::interval)::int AS recent_n
         FROM otp_codes WHERE phone=$1 AND created_at > now() - interval '1 hour'`, [phone, String(RESEND_COOLDOWN_S)]);
    if (p.rows[0].recent_n > 0) throw tooMany(`Please wait ${RESEND_COOLDOWN_S} seconds before requesting another code`);
    if (p.rows[0].hour_n >= MAX_REQUESTS_PER_PHONE_HOUR) throw tooMany('Too many OTP requests. Try later.');

    if (ip && MAX_REQUESTS_PER_IP_HOUR > 0 && !isPrivateIp(ip)) {
      const i = await this.pool.query(`SELECT count(*)::int AS n FROM otp_codes WHERE ip=$1 AND created_at > now() - interval '1 hour'`, [ip]);
      if (i.rows[0].n >= MAX_REQUESTS_PER_IP_HOUR) throw tooMany('Too many OTP requests from this network. Try later.');
    }

    if (process.env.TWILIO_VERIFY_SERVICE_SID) {
      // Reserve the rate-limit slot before calling Twilio. Pending or failed sends cannot log in.
      const slot = await this.pool.query(
        `INSERT INTO otp_codes (phone,code_hash,expires_at,ip,consumed)
         VALUES ($1,'verify:pending',now()+interval '5 minutes',$2,TRUE) RETURNING id`, [phone,ip]);
      const sid = await startVerify(phone);
      await this.pool.query('UPDATE otp_codes SET code_hash=$1,consumed=FALSE WHERE id=$2', ['verify:'+sid,slot.rows[0].id]);
      return {sent:true,expiresInMinutes:OTP_TTL_MIN};
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.pool.query(
      `INSERT INTO otp_codes (phone, code_hash, expires_at, ip) VALUES ($1,$2, now() + ($3 || ' minutes')::interval, $4)`,
      [phone, hash(phone, code), String(OTP_TTL_MIN), ip],
    );
    await this.sms.send(phone, `Your MoveOn code is ${code}. Valid for ${OTP_TTL_MIN} minutes. Do not share it.`);
    return { sent: true, expiresInMinutes: OTP_TTL_MIN };
  }

  async verifyOtp(phoneRaw: string, code: string) {
    const phone = normalizePhone(phoneRaw);
    if (!phone || typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new UnauthorizedException('Incorrect code');

    this.checkPreview(phone);
    const tried = await this.pool.query(
      `SELECT COALESCE(sum(attempts),0)::int AS n FROM otp_codes WHERE phone=$1 AND created_at > now() - interval '1 hour'`, [phone]);
    if (tried.rows[0].n >= MAX_ATTEMPTS_PER_PHONE_HOUR) throw tooMany('Too many attempts. Try again later.');

    // Claim one attempt atomically BEFORE comparing. Parallel guesses cannot exceed the per-code limit
    // (the old read-then-increment let many simultaneous requests all see attempts=0).
    const claim = await this.pool.query(
      `UPDATE otp_codes SET attempts = attempts + 1
        WHERE id = (SELECT id FROM otp_codes WHERE phone=$1 AND consumed=FALSE AND expires_at > now() ORDER BY created_at DESC LIMIT 1)
          AND attempts < $2
        RETURNING id, code_hash`, [phone, MAX_ATTEMPTS_PER_CODE]);
    const otp = claim.rows[0];
    if (!otp) throw new UnauthorizedException('Code expired, not requested, or too many attempts. Request a new code.');

    if (process.env.TWILIO_VERIFY_SERVICE_SID) {
      if (!otp.code_hash.startsWith('verify:') || !await checkVerify(phone,otp.code_hash.slice(7),code))
        throw new UnauthorizedException('Incorrect or expired code');
    } else {
      const a = Buffer.from(otp.code_hash); const b = Buffer.from(hash(phone, code));
      if (!(a.length === b.length && timingSafeEqual(a, b))) throw new UnauthorizedException('Incorrect code');
    }

    // One-time use, even if two correct submissions arrive together; also retire any older live codes.
    const used = await this.pool.query(`UPDATE otp_codes SET consumed=TRUE WHERE id=$1 AND consumed=FALSE RETURNING id`, [otp.id]);
    if (!used.rowCount) throw new UnauthorizedException('Code already used');
    await this.pool.query(`UPDATE otp_codes SET consumed=TRUE WHERE phone=$1 AND consumed=FALSE`, [phone]);

    // Upsert user; every user starts as PASSENGER. Other roles require verification.
    const u = await this.pool.query(
      `INSERT INTO users (phone) VALUES ($1) ON CONFLICT (phone) DO UPDATE SET phone=EXCLUDED.phone RETURNING id`, [phone]);
    const userId: string = u.rows[0].id;
    await this.pool.query(
      `INSERT INTO user_roles (user_id, role, status, granted_at) VALUES ($1,'PASSENGER','VERIFIED', now()) ON CONFLICT DO NOTHING`, [userId]);

    // Only VERIFIED roles are placed in the token.
    const r = await this.pool.query(`SELECT role FROM user_roles WHERE user_id=$1 AND status='VERIFIED'`, [userId]);
    const roles = r.rows.map((x) => x.role as string);
    return { token: signJwt(userId, roles), userId, roles };
  }
}
