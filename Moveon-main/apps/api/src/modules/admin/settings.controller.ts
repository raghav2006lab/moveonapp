import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { CurrentUser, JwtAuthGuard, RolesGuard, Roles } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';
import { DEFAULT_FEE_RULES } from '@moveon/shared';

const queries = {
  cities: `SELECT c.id, c.name || ', ' || c.state AS city, c.active, k.category,
    coalesce(cc.enabled,false) AS enabled, cc.legal_note FROM cities c
    CROSS JOIN unnest(enum_range(NULL::category)) k(category)
    LEFT JOIN city_categories cc ON cc.city_id=c.id AND cc.category=k.category ORDER BY city,k.category`,
  cashback:
    'SELECT id,name,enabled,reward_amount,min_booking_value,budget_total,budget_used FROM cashback_campaigns ORDER BY name',
  commissions: `SELECT f.id,f.category,f.kind,f.basis_points,f.flat_amount,c.name AS city,f.operator_id,f.vehicle_type,f.active_from
    FROM fee_rules f LEFT JOIN cities c ON c.id=f.city_id WHERE active_from<=now() AND (active_to IS NULL OR active_to>now()) ORDER BY active_from DESC`,
};

@Controller('admin/settings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class SettingsController {
  constructor(@Inject(PG_POOL) private pool: Pool) {}

  @Get(':section')
  async list(@Param('section') section: string) {
    if (!Object.hasOwn(queries, section)) throw new BadRequestException('Unknown section');
    const result = await this.pool.query(queries[section as keyof typeof queries]);
    return { rows: result.rows, defaults: section === 'commissions' ? DEFAULT_FEE_RULES : undefined };
  }

  @Post(':section')
  async save(@CurrentUser() user: JwtPayload, @Param('section') section: string, @Body() b: any) {
    if (typeof b?.reason !== 'string' || b.reason.trim().length < 5 || b.reason.length > 500)
      throw new BadRequestException('Provide a reason (5–500 characters)');
    return withTransaction(this.pool, async (c) => {
      let before, after;
      if (b.create && (section === 'cities' || section === 'cashback')) {
        if (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 100)
          throw new BadRequestException('Name required');
        if (section === 'cities') {
          if (typeof b.state !== 'string' || !b.state.trim()) throw new BadRequestException('State required');
          await c.query('LOCK TABLE cities IN SHARE ROW EXCLUSIVE MODE');
          if (
            (
              await c.query('SELECT 1 FROM cities WHERE lower(name)=lower($1) AND lower(state)=lower($2)', [
                b.name.trim(),
                b.state.trim(),
              ])
            ).rowCount
          )
            throw new ConflictException('City already exists');
          after = (
            await c.query('INSERT INTO cities(name,state,active) VALUES($1,$2,true) RETURNING *', [
              b.name.trim(),
              b.state.trim(),
            ])
          ).rows[0];
        } else {
          after = (
            await c.query(
              'INSERT INTO cashback_campaigns(name,enabled,min_booking_value,eligible_categories) VALUES($1,false,5000,enum_range(NULL::category)) RETURNING *',
              [b.name.trim()],
            )
          ).rows[0];
        }
      } else if (section === 'cities') {
        if (typeof b.enabled !== 'boolean') throw new BadRequestException('Choose an activation state');
        const city = await c.query('SELECT active FROM cities WHERE id=$1 FOR UPDATE', [b.id]);
        if (!city.rowCount || (b.enabled && !city.rows[0].active))
          throw new ConflictException('City unavailable');
        before = (
          await c.query('SELECT * FROM city_categories WHERE city_id=$1 AND category=$2', [b.id, b.category])
        ).rows[0];
        after = (
          await c.query(
            `INSERT INTO city_categories(city_id,category,enabled,legal_note) VALUES($1,$2,$3,$4)
          ON CONFLICT(city_id,category) DO UPDATE SET enabled=excluded.enabled,legal_note=excluded.legal_note RETURNING *`,
            [b.id, b.category, b.enabled, b.reason],
          )
        ).rows[0];
      } else if (section === 'cashback') {
        if (
          typeof b.enabled !== 'boolean' ||
          !Number.isSafeInteger(b.reward) ||
          b.reward < 1 ||
          !Number.isSafeInteger(b.minimum) ||
          b.minimum < 5000
        )
          throw new BadRequestException(
            'Enter a positive reward and a minimum booking value of at least ₹50',
          );
        await c.query('LOCK TABLE cashback_campaigns IN SHARE ROW EXCLUSIVE MODE');
        before = (await c.query('SELECT * FROM cashback_campaigns WHERE id=$1', [b.id])).rows[0];
        if (!before) throw new BadRequestException('Unknown campaign');
        if (
          b.enabled &&
          (await c.query('SELECT 1 FROM cashback_campaigns WHERE enabled AND id<>$1', [b.id])).rowCount
        )
          throw new ConflictException('Disable the current campaign first');
        after = (
          await c.query(
            'UPDATE cashback_campaigns SET enabled=$2,reward_amount=$3,min_booking_value=$4 WHERE id=$1 RETURNING *',
            [b.id, b.enabled, b.reward, b.minimum],
          )
        ).rows[0];
      } else if (section === 'commissions') {
        const kind =
          b.category === 'BUS'
            ? b.fixed
              ? 'OPERATOR_FIXED'
              : 'OPERATOR_PERCENT'
            : b.category === 'TAXI'
              ? 'FLAT_PER_SEAT'
              : 'PERCENT';
        const percent = kind.endsWith('PERCENT');
        if (
          !Number.isSafeInteger(b.value) ||
          b.value < 0 ||
          (percent && b.value > 10000) ||
          (b.category === 'BUS' && !b.operator)
        )
          throw new BadRequestException('Invalid fee or bus operator');
        const operator = b.category === 'BUS' ? b.operator : null;
        await c.query('LOCK TABLE fee_rules IN SHARE ROW EXCLUSIVE MODE');
        before = (
          await c.query(
            `UPDATE fee_rules SET active_to=clock_timestamp() WHERE category=$1 AND operator_id IS NOT DISTINCT FROM $2::uuid
          AND city_id IS NULL AND vehicle_type IS NULL AND campaign_id IS NULL AND active_to IS NULL AND active_from<=now() RETURNING id`,
            [b.category, operator],
          )
        ).rows;
        after = (
          await c.query(
            `INSERT INTO fee_rules(category,operator_id,kind,basis_points,flat_amount,created_by,active_from)
          VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()) RETURNING *`,
            [b.category, operator, kind, percent ? b.value : null, percent ? null : b.value, user.sub],
          )
        ).rows[0];
      } else throw new BadRequestException('Unknown section');
      await c.query(
        `INSERT INTO audit_logs(actor_id,action,entity,entity_id,before,after) VALUES($1,'SETTINGS_CHANGE',$2,$3,$4,$5)`,
        [user.sub, section, after.id ?? b.id, JSON.stringify(before ?? null), { after, reason: b.reason }],
      );
      return { saved: true };
    });
  }
}
