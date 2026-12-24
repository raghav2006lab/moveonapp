import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Post,
  UseGuards,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { CurrentUser, JwtAuthGuard } from '../auth/guards';
import type { JwtPayload } from '../auth/jwt';
import { S3Storage } from '../verification/s3.provider';
import { VerificationService } from '../verification/verification.service';
import { photoSubmitted } from './ride-access';

@Controller('profile/vehicles')
@UseGuards(JwtAuthGuard)
export class RideSetupController {
  private storage = new S3Storage();
  constructor(@Inject(PG_POOL) private pool: Pool) {}
  @Get() async list(@CurrentUser() u: JwtPayload) {
    return (
      await this.pool.query(
        `SELECT id, registration_number AS label, vehicle_type AS type, seats,status,is_commercial AS commercial,
      ${photoSubmitted} AS photo FROM vehicles WHERE owner_id=$1 ORDER BY registration_number`,
        [u.sub],
      )
    ).rows;
  }
  @Post() add(@CurrentUser() u: JwtPayload, @Body() body: Parameters<VerificationService['addVehicle']>[1]) {
    return new VerificationService(this.pool, this.storage).addVehicle(u.sub, body);
  }
  @Post('photo') async photo(@CurrentUser() u: JwtPayload, @Body() body: { vehicleId: string; key?: string }) {
    if (!process.env.S3_BUCKET) throw new ServiceUnavailableException('Photo storage unavailable');
    if (!/^[a-f0-9-]{36}$/i.test(body?.vehicleId)) throw new BadRequestException('Select a vehicle');
    const id = body.vehicleId;
    const owned = await this.pool.query('SELECT id FROM vehicles WHERE id=$1 AND owner_id=$2', [id, u.sub]);
    if (!owned.rowCount) throw new BadRequestException('Select your own vehicle');
    const prefix = 'docs/' + u.sub + '/vehicle-' + id + '-';
    const maxBytes = 4000000;
    if (!body.key) {
      const key = prefix + randomUUID();
      return { key, ...(await this.storage.presignUpload({ key, contentType: 'image/jpeg', maxBytes })) };
    }
    if (
      typeof body.key !== 'string' ||
      !body.key.startsWith(prefix) ||
      !/^[-a-f0-9]{36}$/.test(body.key.slice(prefix.length))
    )
      throw new BadRequestException('Invalid photo');
    await this.storage.check(body.key, { 'image/jpeg': maxBytes });
    await this.pool.query(
      `INSERT INTO documents(user_id,vehicle_id,doc_type,storage_key,content_type)
      SELECT $1,$2,'VEHICLE_PHOTO',$3,'image/jpeg' WHERE NOT EXISTS (SELECT FROM documents WHERE storage_key=$3)`,
      [u.sub, id, body.key],
    );
    return { submitted: true };
  }
}
