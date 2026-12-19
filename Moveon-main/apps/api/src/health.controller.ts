import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from './db/db.module';

@Controller('health')
export class HealthController {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  @Get()
  ok() {
    return { status: 'ok', service: 'moveon-api' };
  }

  @Get('ready')
  async ready() {
    try {
      const result = await this.pool.query({
        text: 'SELECT 1 FROM schema_migrations WHERE name=$1',
        values: ['013_city_and_zero_amount_guards.sql'],
      });
      if (!result.rowCount) throw new Error('Migration missing');
      return {status:'ready'};
    } catch {
      throw new ServiceUnavailableException('Database unavailable or migrations pending');
    }
  }
}
