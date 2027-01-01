import {sandbox,sandboxQR} from '../../sandbox';
import { OAuth2Client } from 'google-auth-library';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { otpConfigured } from './twofactor';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {Pool,PoolClient} from 'pg';
import {withTransaction} from '../../db/tx';
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { PG_POOL } from '../../db/db.module';
import { signJwt } from './jwt';
import { SMS_PROVIDER, SmsProvider } from './sms.provider';

const OTP_TTL_MIN = 5;
const MAX_ATTEMPTS_PER_CODE = 5;
const MAX_ATTEMPTS_PER_PHONE_HOUR = 10; // across all codes, so asking for fresh codes does not reset the guess budget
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

// Explicit preview allowlist only. Duplicate spellings must never create another driver.
export function trialDrivers(env:NodeJS.ProcessEnv=process.env):string[] {
  const first=normalizePhone(env.MOVEON_UAT_DRIVER_PHONE);
  if(!first || env.MOVEON_SEARCH_PREVIEW!=='true'||env.MOVEON_HEALTH_ONLY!=='true')return [];
  const raw=env.MOVEON_UAT_EXTRA_DRIVERS?.trim();
  const numbers=[first,...(raw?raw.split(',').map(x=>normalizePhone(x)??''):[])];
  if(numbers.length>10 || new Set(numbers).size!==numbers.length ||
    numbers.some(n=>!/^\+91[6-9]\d{9}$/.test(n)||n===normalizePhone(env.MOVEON_OTP_TEST_PHONE)))
    throw Error('Invalid or duplicate preview driver account');
  return numbers;
}

/** Private/loopback addresses mean we are behind a proxy and cannot see the real client: skip the per-IP limit rather than lock everyone out. */
export function isPrivateIp(ip: string): boolean {
  const v = ip.replace(/^::ffff:/i, '');
  return (
    v === '::1' ||
    /^127\./.test(v) ||
    /^10\./.test(v) ||
    /^192\.168\./.test(v) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(v) ||
    /^169\.254\./.test(v) ||
    /^f[cd][0-9a-f]{2}:/i.test(v) ||
    /^fe80:/i.test(v)
  );
}

const tooMany = (msg: string) => new HttpException(msg, HttpStatus.TOO_MANY_REQUESTS);

@Injectable()
export class AuthService {
  constructor(
    @Inject(PG_POOL) private pool: Pool,
    @Inject(SMS_PROVIDER) private sms: SmsProvider,
  ) {}

  private checkPreview(phone: string) {
    if(sandbox){
      if(!/^\+91[6-9]\d{9}$/.test(phone))throw new BadRequestException('Enter a valid Indian mobile number');
      return;
    }
    if (process.env.MOVEON_HEALTH_ONLY !== 'true') return;
    const passenger = normalizePhone(process.env.MOVEON_OTP_TEST_PHONE);
    if (!otpConfigured() || (phone !== passenger && !trialDrivers().includes(phone)))
      throw new UnauthorizedException('This number is not enabled for testing');
  }

  async requestOtp(phoneRaw: string, ip: string | null = null) {
    const phone = normalizePhone(phoneRaw);
    if (!phone) throw new BadRequestException('Invalid phone number');

    this.checkPreview(phone);
    const reserve=async (db:Pool|PoolClient)=>{
    // Serialize preview quotas across replicas. Never hold this lock during delivery.
    if(sandbox)await db.query('SELECT pg_advisory_xact_lock(807716)');
    const p = await db.query(
      `SELECT count(*)::int AS hour_n, count(*) FILTER (WHERE created_at > now() - ($2 || ' seconds')::interval)::int AS recent_n
         FROM otp_codes WHERE phone=$1 AND created_at > now() - interval '1 hour'`,
      [phone, String(RESEND_COOLDOWN_S)],
    );
    if (p.rows[0].recent_n > 0)
      throw tooMany(`Please wait ${RESEND_COOLDOWN_S} seconds before requesting another code`);
    if (p.rows[0].hour_n >= MAX_REQUESTS_PER_PHONE_HOUR) throw tooMany('Too many OTP requests. Try later.');

    if (ip && MAX_REQUESTS_PER_IP_HOUR > 0 && !isPrivateIp(ip)) {
      const i = await db.query(
        `SELECT count(*)::int AS n FROM otp_codes WHERE ip=$1 AND created_at > now() - interval '1 hour'`,
        [ip],
      );
      if (i.rows[0].n >= MAX_REQUESTS_PER_IP_HOUR)
        throw tooMany('Too many OTP requests from this network. Try later.');
    }

    if(sandbox){
      const recent=await db.query("SELECT count(*)::int n FROM otp_codes WHERE created_at>now()-interval '1 hour'");
      if(recent.rows[0].n>=(Number(process.env.UAT_SMS_HOURLY_LIMIT)||60))throw tooMany('Test SMS limit reached. Try again later.');
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    // Count failed sends against the rate limit, but never accept an undelivered code.
    const slot = await db.query(
      `INSERT INTO otp_codes (phone,code_hash,expires_at,ip,consumed)
       VALUES ($1,$2,now()+interval '5 minutes',$3,TRUE) RETURNING id`,
      [phone, hash(phone, code), ip],
    );
    return {code,slot};
    };
    const {code,slot}=sandbox?await withTransaction(this.pool,reserve):await reserve(this.pool);
    await this.sms.send(phone, code);
    await this.pool.query('UPDATE otp_codes SET consumed=FALSE WHERE id=$1', [slot.rows[0].id]);
    return { sent: true, expiresInMinutes: OTP_TTL_MIN };
  }

  private readonly verifier = new OAuth2Client();
  private async identity(idToken: string) {
    const audience = process.env.GOOGLE_WEB_CLIENT_ID;
    if (!audience) throw new ServiceUnavailableException('Google sign-in is not configured');
    try {
      if (typeof idToken !== 'string' || !idToken || idToken.length > 8192) throw Error();
      const ticket = await this.verifier.verifyIdToken({ idToken, audience });
      const p = ticket.getPayload();
      if (!p?.sub || !p.email_verified || !p.email) throw Error();
      return {sub:p.sub,email:p.email.trim().toLowerCase(),name:p.name?.trim().slice(0,80)||null};
    } catch {
      throw new UnauthorizedException('Sign in with Google again');
    }
  }
  // Only fill blanks. An email match never grants access to another phone account.
  private async fillProfile(id:string, profile:{sub:string;name:string|null;email:string}) {
    try {
      await this.pool.query(`UPDATE users SET
        full_name=CASE WHEN length(trim(coalesce(full_name,'')))<2 THEN $3 ELSE full_name END,
        email=coalesce(nullif(trim(email),''),$4)
        WHERE id=$1 AND google_sub=$2 AND
        (length(trim(coalesce(full_name,'')))<2 OR coalesce(trim(email),'')='')`,
        [id,profile.sub,profile.name,profile.email]);
    } catch(e:any) {
      if(e.code!=='23505')throw e;
      await this.pool.query("UPDATE users SET full_name=$3 WHERE id=$1 AND google_sub=$2 AND length(trim(coalesce(full_name,'')))<2",[id,profile.sub,profile.name]);
    }
  }
  async google(idToken: string) {
    const profile=await this.identity(idToken);
    const {sub}=profile;
    const { rows } = await this.pool.query('SELECT id,phone FROM users WHERE google_sub=$1', [sub]);
    if (!rows.length) return { phoneRequired: true };
    this.checkPreview(rows[0].phone);
    await this.fillProfile(rows[0].id,profile);
    return this.session(rows[0].id);
  }
  async verifyOtp(phoneRaw: string, code: string, googleToken?: string) {
    const phone = normalizePhone(phoneRaw);
    if (!phone || typeof code !== 'string' || !/^\d{6}$/.test(code))
      throw new UnauthorizedException('Incorrect code');

    this.checkPreview(phone);
    const tried = await this.pool.query(
      `SELECT COALESCE(sum(attempts),0)::int AS n FROM otp_codes WHERE phone=$1 AND created_at > now() - interval '1 hour'`,
      [phone],
    );
    if (tried.rows[0].n >= MAX_ATTEMPTS_PER_PHONE_HOUR) throw tooMany('Too many attempts. Try again later.');

    // Claim one attempt atomically BEFORE comparing. Parallel guesses cannot exceed the per-code limit
    // (the old read-then-increment let many simultaneous requests all see attempts=0).
    const claim = await this.pool.query(
      `UPDATE otp_codes SET attempts = attempts + 1
        WHERE id = (SELECT id FROM otp_codes WHERE phone=$1 AND consumed=FALSE AND expires_at > now() ORDER BY created_at DESC LIMIT 1)
          AND attempts < $2
        RETURNING id, code_hash`,
      [phone, MAX_ATTEMPTS_PER_CODE],
    );
    const otp = claim.rows[0];
    if (!otp)
      throw new UnauthorizedException(
        'Code expired, not requested, or too many attempts. Request a new code.',
      );

    const a = Buffer.from(otp.code_hash);
    const b = Buffer.from(hash(phone, code));
    if (!(a.length === b.length && timingSafeEqual(a, b))) throw new UnauthorizedException('Incorrect code');

    const subject = googleToken === undefined ? undefined : await this.identity(googleToken);
    // One-time use, even if two correct submissions arrive together; also retire any older live codes.
    const used = await this.pool.query(
      `UPDATE otp_codes SET consumed=TRUE WHERE id=$1 AND consumed=FALSE RETURNING id`,
      [otp.id],
    );
    if (!used.rowCount) throw new UnauthorizedException('Code already used');
    await this.pool.query(`UPDATE otp_codes SET consumed=TRUE WHERE phone=$1 AND consumed=FALSE`, [phone]);

    // Upsert user; every user starts as PASSENGER. Other roles require verification.
    const u = await this.pool.query(
      `INSERT INTO users (phone) VALUES ($1) ON CONFLICT (phone) DO UPDATE SET phone=EXCLUDED.phone RETURNING id`,
      [phone],
    );
    const userId: string = u.rows[0].id;
    await this.pool.query(
      `INSERT INTO user_roles (user_id, role, status, granted_at) VALUES ($1,'PASSENGER','VERIFIED', now()) ON CONFLICT DO NOTHING`,
      [userId],
    );

    if (subject) {
      const conflict = new ConflictException(
        'This Google account or phone is already linked. Use phone sign-in.',
      );
      try {
        const linked = await this.pool.query(
          'UPDATE users SET google_sub=$1 WHERE id=$2 AND (google_sub IS NULL OR google_sub=$1)',
          [subject.sub, userId],
        );
        if (!linked.rowCount) throw conflict;
        await this.fillProfile(userId,subject);
      } catch (e: any) {
        if (e.code === '23505') throw conflict;
        throw e;
      }
    }
    return this.session(userId);
  }
  private async session(userId: string) {
    // Only VERIFIED roles are placed in the token.
    const r = await this.pool.query(`SELECT role FROM user_roles WHERE user_id=$1 AND status='VERIFIED'`, [
      userId,
    ]);
    const roles = r.rows.map((x) => x.role as string);
    return { token: signJwt(userId, roles), userId, roles };
  }
}
