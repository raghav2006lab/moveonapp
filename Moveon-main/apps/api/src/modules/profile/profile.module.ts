import { RideSetupController } from "./ride-setup.controller";
import { BadRequestException, ConflictException, Controller, Delete, Get, Body, Inject, Injectable, Param, Patch, Post, UseGuards, Module } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { AuthModule } from '../auth/auth.module';
import { JwtAuthGuard, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

const PHONE_RE = /^\+?[1-9]\d{9,14}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_CONTACTS = 5;

@Injectable()
export class ProfileService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  async get(userId: string) {
    const { rows } = await this.pool.query(`SELECT id, phone, email, email_verified, full_name, photo_url, city_id FROM users WHERE id=$1`, [userId]);
    return rows[0];
  }

  async update(userId: string, b: { fullName?: string; email?: string; cityId?: string }) {
    if (b.fullName !== undefined && (typeof b.fullName !== "string" || b.fullName.trim().length < 2 || b.fullName.length > 80)) throw new BadRequestException('Name must be 2-80 characters');
    if (b.email !== undefined && (typeof b.email !== "string" || !EMAIL_RE.test(b.email))) throw new BadRequestException('Enter a valid email');
    await this.pool.query(
      `UPDATE users SET full_name = COALESCE($2, full_name),
              email_verified = CASE WHEN $3::text IS NOT NULL AND $3 IS DISTINCT FROM email THEN FALSE ELSE email_verified END,
              email = COALESCE($3, email), city_id = COALESCE($4, city_id) WHERE id=$1`,
      [userId, b.fullName?.trim() ?? null, b.email?.toLowerCase() ?? null, b.cityId ?? null]);
    return this.get(userId);
  }

  async contacts(userId: string) {
    const { rows } = await this.pool.query(`SELECT id, name, phone FROM emergency_contacts WHERE user_id=$1 ORDER BY id`, [userId]);
    return rows;
  }

  async addContact(userId: string, b: { name: string; phone: string }) {
    if (!b?.name || b.name.trim().length < 2 || b.name.length > 60) throw new BadRequestException('Contact name required');
    if (!PHONE_RE.test(b?.phone ?? '')) throw new BadRequestException('Enter a valid phone number');
    const me = await this.pool.query(`SELECT phone FROM users WHERE id=$1`, [userId]);
    if (me.rows[0]?.phone === b.phone) throw new BadRequestException('Add someone other than yourself');
    const n = await this.pool.query(`SELECT count(*)::int AS n FROM emergency_contacts WHERE user_id=$1`, [userId]);
    if (n.rows[0].n >= MAX_CONTACTS) throw new ConflictException(`You can add up to ${MAX_CONTACTS} trusted contacts`);
    const r = await this.pool.query(`INSERT INTO emergency_contacts (user_id, name, phone) VALUES ($1,$2,$3) RETURNING id`, [userId, b.name.trim(), b.phone]);
    return { id: r.rows[0].id };
  }

  async removeContact(userId: string, id: string) {
    await this.pool.query(`DELETE FROM emergency_contacts WHERE id=$1 AND user_id=$2`, [id, userId]);
    return { removed: true };
  }
}

@Controller('profile')
@UseGuards(JwtAuthGuard)
export class ProfileController {
  constructor(private p: ProfileService) {}
  @Get() get(@CurrentUser() u: JwtPayload) { return this.p.get(u.sub); }
  @Patch() update(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.p.update(u.sub, b); }
  @Get('emergency-contacts') contacts(@CurrentUser() u: JwtPayload) { return this.p.contacts(u.sub); }
  @Post('emergency-contacts') add(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.p.addContact(u.sub, b); }
  @Delete('emergency-contacts/:id') remove(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.p.removeContact(u.sub, id); }
}

@Module({ imports: [AuthModule], providers: [ProfileService], controllers: [ProfileController, RideSetupController] })
export class ProfileModule {}
