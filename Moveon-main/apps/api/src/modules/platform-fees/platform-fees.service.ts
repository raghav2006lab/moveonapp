import { Injectable, BadRequestException } from '@nestjs/common';
import { PoolClient } from 'pg';
import { Category, FeeRule, DEFAULT_FEE_RULES, calculatePlatformFee, previewPlatformFee } from '@moveon/shared';

@Injectable()
export class PlatformFeesService {
  /**
   * Resolve the most specific active fee rule:
   * operator > vehicle type > city > category default.
   * BUS has NO default: an operator-specific rule is mandatory.
   */
  async resolveRule(
    db: PoolClient,
    q: { category: Category; cityId?: string; vehicleType?: string; operatorId?: string },
  ): Promise<FeeRule> {
    const { rows } = await db.query(
      `SELECT kind, basis_points, flat_amount FROM fee_rules
       WHERE category = $1
         AND active_from <= now() AND (active_to IS NULL OR active_to > now())
         AND ($2::uuid IS NULL OR city_id IS NULL OR city_id = $2)
         AND ($3::text IS NULL OR vehicle_type IS NULL OR vehicle_type = $3)
         AND ($4::uuid IS NULL OR operator_id IS NULL OR operator_id = $4)
       ORDER BY (operator_id IS NOT NULL) DESC, (vehicle_type IS NOT NULL) DESC,
                (city_id IS NOT NULL) DESC, active_from DESC
       LIMIT 1`,
      [q.category, q.cityId ?? null, q.vehicleType ?? null, q.operatorId ?? null],
    );
    if (rows[0]) return this.rowToRule(rows[0]);
    if (q.category === 'BUS') throw new BadRequestException('No fee rule configured for this bus operator');
    return DEFAULT_FEE_RULES[q.category];
  }

  private rowToRule(r: any): FeeRule {
    switch (r.kind) {
      case 'PERCENT': return { kind: 'PERCENT', basisPoints: r.basis_points };
      case 'OPERATOR_PERCENT': return { kind: 'OPERATOR_PERCENT', basisPoints: r.basis_points };
      case 'FLAT_PER_SEAT': return { kind: 'FLAT_PER_SEAT', amountPerSeat: Number(r.flat_amount) };
      case 'OPERATOR_FIXED': return { kind: 'OPERATOR_FIXED', amountPerBooking: Number(r.flat_amount) };
      default: throw new BadRequestException('Unknown fee rule');
    }
  }

  preview(category: Category, rule: FeeRule, amount: number, seats: number) {
    return previewPlatformFee({ category, rule, amount, seats });
  }

  onCompletion(category: Category, rule: FeeRule, amount: number, seats: number) {
    return calculatePlatformFee({ category, rule, amount, seats, completed: true });
  }
}
