import {relayEnabled} from './common/relay';
import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from './db/db.module';

@Controller('health')
export class HealthController {
  static mode = 'unknown';
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  @Get()
  ok() {
    return { status:'ok',service:'moveon-api',mode:HealthController.mode,
      ...(HealthController.mode==='ride-preview'?{dispatchVersion:3,privateCallsConfigured:relayEnabled(),documentStorageConfigured:!!process.env.S3_BUCKET,driverReview:'manual',liveMoney:false,checkout:'qr-preview',otpRoute:'SMS',otpTemplateConfigured:!!process.env.TWOFACTOR_OTP_TEMPLATE?.trim()}:{}),
      ...(HealthController.mode==='full' && process.env.MOVEON_DRIVER_APPLICATIONS==='true' && process.env.S3_BUCKET
        ? {driverApplications:true} : {}) };
  }

  @Get('ready')
  async ready() {
    try {
      const result = await this.pool.query({
        text: 'SELECT 1 FROM schema_migrations WHERE name=$1',
        values: [HealthController.mode==='ride-preview'||HealthController.mode==='full'?'020_money.sql':'014_community.sql'],
      });
      if (!result.rowCount) throw new Error('Migration missing');
      return {status:'ready'};
    } catch {
      throw new ServiceUnavailableException('Database unavailable or migrations pending');
    }
  }
}
