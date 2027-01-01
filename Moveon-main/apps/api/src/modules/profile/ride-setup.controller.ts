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
import { driverChecks, photoSubmitted } from './ride-access';

@Controller('profile/vehicles')
@UseGuards(JwtAuthGuard)
export class RideSetupController {
  private storage = new S3Storage();
  constructor(@Inject(PG_POOL) private pool: Pool) {}
  @Get() async list(@CurrentUser() u: JwtPayload) {
    return (
      await this.pool.query(
        `SELECT id, registration_number AS label, vehicle_type AS type, seats,status,is_commercial AS commercial,
      make,model,colour,body_style,${driverChecks},${photoSubmitted} AS photo FROM vehicles WHERE owner_id=$1 ORDER BY registration_number`,
        [u.sub],
      )
    ).rows;
  }
  @Post() add(@CurrentUser() u: JwtPayload, @Body() body: Parameters<VerificationService['addVehicle']>[1]) {
    return new VerificationService(this.pool, this.storage).addVehicle(u.sub, body);
  }
  @Post('details')
  async details(
    @CurrentUser() u: JwtPayload,
    @Body() b: { vehicleId: string; make: string; model: string; colour: string; style: string },
  ) {
    if (
      !/^[a-f0-9-]{36}$/i.test(b?.vehicleId) ||
      [b.make, b.model, b.colour].some((v) => typeof v !== 'string' || !v.trim() || v.length > 48)
    )
      throw new BadRequestException('Enter make, model and colour');
    const types: Record<string, string[]> = {
      CAR: ['Sedan', 'Hatchback', 'Other'],
      SUV: ['SUV'],
      VAN: ['Van'],
      MINI_TRUCK:['Mini-truck'],
      AUTO: ['Auto'],
      BIKE: ['Bike'],
      MINIBUS: ['Minibus'],
    };
    const car = await this.pool.query('SELECT vehicle_type FROM vehicles WHERE id=$1 AND owner_id=$2', [
      b.vehicleId,
      u.sub,
    ]);
    if (!car.rowCount || !types[car.rows[0].vehicle_type]?.includes(b.style))
      throw new BadRequestException('Choose a matching vehicle type');
    await this.pool.query(
      `WITH changed AS (UPDATE vehicles SET make=$3,model=$4,colour=$5,body_style=$6,
         status=CASE WHEN status='VERIFIED' AND (make,model,colour,body_style) IS DISTINCT FROM ($3,$4,$5,$6)
           THEN 'PENDING'::verification_status ELSE status END WHERE id=$1 AND owner_id=$2 RETURNING id,status)
         UPDATE documents SET status='PENDING',reviewed_at=NULL,reviewed_by=NULL
         WHERE id=(SELECT d.id FROM documents d JOIN changed ON changed.id=d.vehicle_id
             WHERE changed.status='PENDING' AND d.doc_type='RC' ORDER BY d.created_at DESC LIMIT 1)
           AND status='VERIFIED'`,
      [b.vehicleId, u.sub, b.make.trim(), b.model.trim(), b.colour.trim(), b.style],
    );
    return { saved: true };
  }
  @Post('photo') async photo(
    @CurrentUser() u: JwtPayload,
    @Body() body: { vehicleId: string; key?: string; kind?: string; expiry?: string },
  ) {
    if (!process.env.S3_BUCKET) throw new ServiceUnavailableException('Photo storage unavailable');
    if (!/^[a-f0-9-]{36}$/i.test(body?.vehicleId)) throw new BadRequestException('Select a vehicle');
    const id = body.vehicleId;
    const owned = await this.pool.query('SELECT id FROM vehicles WHERE id=$1 AND owner_id=$2', [id, u.sub]);
    if (!owned.rowCount) throw new BadRequestException('Select your own vehicle');
    const kind = body.kind ?? 'VEHICLE_PHOTO';
    if (!['DRIVER_PHOTO', 'VEHICLE_PHOTO', 'LICENCE'].includes(kind))
      throw new BadRequestException('Invalid document type');
    const expiry = kind === 'LICENCE' ? body.expiry : null;
    if (
      kind === 'LICENCE' &&
      (!expiry ||
        !/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
        !Number.isFinite(Date.parse(expiry)) ||
        new Date(expiry).toISOString().slice(0, 10) !== expiry ||
        Date.parse(expiry) <= Date.now())
    )
      throw new BadRequestException('Enter a valid future licence expiry date');
    const prefix = 'docs/' + u.sub + '/' + kind + '-' + id + '-';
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
      `INSERT INTO documents(user_id,vehicle_id,doc_type,storage_key,content_type,expires_on)
      SELECT $1,$2,$4,$3,'image/jpeg',$5 WHERE NOT EXISTS (SELECT FROM documents WHERE storage_key=$3)`,
      [u.sub, kind === 'VEHICLE_PHOTO' ? id : null, body.key, kind, expiry],
    );
    return { submitted: true };
  }
}
