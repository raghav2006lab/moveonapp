import { Category, Paise } from './types';

/**
 * Fee configuration. Snapshot this onto the booking at confirmation time so
 * later admin changes never silently alter confirmed bookings.
 */
export type FeeRule =
  | { kind: 'PERCENT'; basisPoints: number } // 500 = 5%
  | { kind: 'FLAT_PER_SEAT'; amountPerSeat: Paise } // taxi: 2000 paise = INR 20
  | { kind: 'OPERATOR_PERCENT'; basisPoints: number } // bus: negotiated per operator
  | { kind: 'OPERATOR_FIXED'; amountPerBooking: Paise }; // bus: fixed booking fee

export const DEFAULT_FEE_RULES: Record<Exclude<Category, 'BUS'>, FeeRule> = {
  CAR_POOL: { kind: 'PERCENT', basisPoints: 500 },
  TAXI: { kind: 'FLAT_PER_SEAT', amountPerSeat: 2000 },
  BIKE_POOL: { kind: 'PERCENT', basisPoints: 500 },
  OFFICE_COMMUTE: { kind: 'PERCENT', basisPoints: 500 },
};
// NOTE: BUS intentionally has no default. A negotiated rule must be set per operator.

export interface FeeInput {
  category: Category;
  rule: FeeRule;
  /** Eligible listed ride/ticket amount in paise (for all seats in the booking). */
  amount: Paise;
  /** Seats in this booking. */
  seats: number;
  /** Only true once trip is completed for this booking. Fee is not charged otherwise. */
  completed: boolean;
}

export interface FeeResult {
  platformFee: Paise;
  publisherReceives: Paise;
}

const validate = (i: FeeInput) => {
  if (!Number.isInteger(i.amount) || i.amount < 0) throw new Error('amount must be non-negative integer paise');
  if (!Number.isInteger(i.seats) || i.seats < 1) throw new Error('seats must be a positive integer');
};

export function calculatePlatformFee(input: FeeInput): FeeResult {
  validate(input);
  // No fee for cancelled/uncompleted bookings.
  if (!input.completed) return { platformFee: 0, publisherReceives: input.amount };

  let fee: Paise;
  switch (input.rule.kind) {
    case 'PERCENT':
    case 'OPERATOR_PERCENT':
      fee = Math.round((input.amount * input.rule.basisPoints) / 10000);
      break;
    case 'FLAT_PER_SEAT':
      fee = input.rule.amountPerSeat * input.seats;
      break;
    case 'OPERATOR_FIXED':
      fee = input.rule.amountPerBooking;
      break;
  }
  fee = Math.min(fee, input.amount); // never exceed the amount
  return { platformFee: fee, publisherReceives: input.amount - fee };
}

/** Pre-publish / pre-booking preview (shows fee as it would apply on completion). */
export function previewPlatformFee(input: Omit<FeeInput, 'completed'>): FeeResult {
  return calculatePlatformFee({ ...input, completed: true });
}
