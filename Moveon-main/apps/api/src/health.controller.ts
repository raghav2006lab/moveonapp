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
      ...(HealthController.mode==='ride-preview'?{dispatchVersion:2,checkout:'qr-preview',otpRoute:'SMS',otpTemplateConfigured:!!process.env.TWOFACTOR_OTP_TEMPLATE?.trim()}:{}),
      ...(HealthController.mode==='full' && process.env.MOVEON_DRIVER_APPLICATIONS==='true' && process.env.S3_BUCKET
        ? {driverApplications:true} : {}) };
  }

  @Get('ready')
  async ready() {
    try {
      const result = await this.pool.query({
        text: 'SELECT 1 FROM schema_migrations WHERE name=$1',
        values: [process.env.MOVEON_HEALTH_ONLY==='true'?'014_community.sql':'015_dropoff.sql'],
      });
      if (!result.rowCount) throw new Error('Migration missing');
      return {status:'ready'};
    } catch {
      throw new ServiceUnavailableException('Database unavailable or migrations pending');
    }
  }
}
