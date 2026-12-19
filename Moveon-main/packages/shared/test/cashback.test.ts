import { describe, it, expect } from 'vitest';
import { evaluateCashback, DEFAULT_CAMPAIGN, MIN_WELCOME_BOOKING_PAISE, BookingForCashback } from '../src';

const user = { hasEverBeenGranted: false, flaggedDuplicateAccount: false };
const base: BookingForCashback = {
  category: 'BUS', amount: 50000, paymentStatus: 'SUCCESS', bookingStatus: 'CONFIRMED',
  completionVerified: false, flaggedFraud: false, selfBooking: false,
};

describe('welcome cashback', () => {
  it('default reward is ₹100', () => expect(DEFAULT_CAMPAIGN.rewardAmount).toBe(10000));

  it('eligible before any booking', () => {
    expect(evaluateCashback(DEFAULT_CAMPAIGN, user, null).status).toBe('ELIGIBLE');
  });

  it('payment success alone is only PENDING, never EARNED', () => {
    expect(evaluateCashback(DEFAULT_CAMPAIGN, user, base).status).toBe('PENDING_COMPLETION');
  });

  it('EARNED only when paid + completed + verified', () => {
    const r = evaluateCashback(DEFAULT_CAMPAIGN, user, { ...base, bookingStatus: 'COMPLETED', completionVerified: true });
    expect(r.status).toBe('EARNED');
  });

  it('completed but unverified stays pending', () => {
    const r = evaluateCashback(DEFAULT_CAMPAIGN, user, { ...base, bookingStatus: 'COMPLETED', completionVerified: false });
    expect(r.status).toBe('PENDING_COMPLETION');
  });

  it('once per user across all categories', () => {
    const r = evaluateCashback(DEFAULT_CAMPAIGN, { ...user, hasEverBeenGranted: true }, { ...base, category: 'TAXI', bookingStatus: 'COMPLETED', completionVerified: true });
    expect(r.status).toBe('NOT_ELIGIBLE');
  });

  it('cancelled / refunded / fraud / self-booking do not qualify', () => {
    expect(evaluateCashback(DEFAULT_CAMPAIGN, user, { ...base, bookingStatus: 'CANCELLED' }).status).toBe('NOT_ELIGIBLE');
    expect(evaluateCashback(DEFAULT_CAMPAIGN, user, { ...base, paymentStatus: 'REFUNDED' }).status).toBe('NOT_ELIGIBLE');
    expect(evaluateCashback(DEFAULT_CAMPAIGN, user, { ...base, flaggedFraud: true }).status).toBe('NOT_ELIGIBLE');
    expect(evaluateCashback(DEFAULT_CAMPAIGN, user, { ...base, selfBooking: true }).status).toBe('NOT_ELIGIBLE');
  });

  it('disabled campaign or duplicate account is not eligible', () => {
    expect(evaluateCashback({ ...DEFAULT_CAMPAIGN, enabled: false }, user, null).status).toBe('NOT_ELIGIBLE');
    expect(evaluateCashback(DEFAULT_CAMPAIGN, { ...user, flaggedDuplicateAccount: true }, null).status).toBe('NOT_ELIGIBLE');
  });

  it('a free or tiny booking never earns the welcome cashback', () => {
    const done = { ...base, bookingStatus: 'COMPLETED' as const, completionVerified: true };
    expect(evaluateCashback(DEFAULT_CAMPAIGN, user, { ...done, amount: 0 }).status).toBe('NOT_ELIGIBLE');
    expect(evaluateCashback(DEFAULT_CAMPAIGN, user, { ...done, amount: MIN_WELCOME_BOOKING_PAISE - 1 }).status).toBe('NOT_ELIGIBLE');
    expect(evaluateCashback(DEFAULT_CAMPAIGN, user, { ...done, amount: MIN_WELCOME_BOOKING_PAISE }).status).toBe('EARNED');
  });

  it('a campaign configured with a minimum of 0 still cannot reward a free booking', () => {
    const lax = { ...DEFAULT_CAMPAIGN, minBookingValue: 0 };
    const done = { ...base, bookingStatus: 'COMPLETED' as const, completionVerified: true, amount: 0 };
    expect(evaluateCashback(lax, user, done).status).toBe('NOT_ELIGIBLE');
  });
});
