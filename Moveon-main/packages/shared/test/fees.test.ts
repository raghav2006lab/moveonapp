import { describe, it, expect } from 'vitest';
import { calculatePlatformFee, previewPlatformFee, DEFAULT_FEE_RULES, inr } from '../src';

describe('platform fees', () => {
  it('car pool: 5% of ₹600 = ₹30, publisher gets ₹570', () => {
    const r = calculatePlatformFee({ category: 'CAR_POOL', rule: DEFAULT_FEE_RULES.CAR_POOL, amount: inr(600), seats: 1, completed: true });
    expect(r.platformFee).toBe(inr(30));
    expect(r.publisherReceives).toBe(inr(570));
  });

  it('taxi: ₹20 per completed seat, ₹500 seat -> driver gets ₹480', () => {
    const r = calculatePlatformFee({ category: 'TAXI', rule: DEFAULT_FEE_RULES.TAXI, amount: inr(500), seats: 1, completed: true });
    expect(r.platformFee).toBe(inr(20));
    expect(r.publisherReceives).toBe(inr(480));
  });

  it('taxi: 3 seats pays ₹60 fee', () => {
    const r = calculatePlatformFee({ category: 'TAXI', rule: DEFAULT_FEE_RULES.TAXI, amount: inr(1500), seats: 3, completed: true });
    expect(r.platformFee).toBe(inr(60));
  });

  it('bike pool: 5% of ₹200 = ₹10', () => {
    const r = calculatePlatformFee({ category: 'BIKE_POOL', rule: DEFAULT_FEE_RULES.BIKE_POOL, amount: inr(200), seats: 1, completed: true });
    expect(r.platformFee).toBe(inr(10));
    expect(r.publisherReceives).toBe(inr(190));
  });

  it('bus: uses operator-specific rule (no universal default)', () => {
    const pct = calculatePlatformFee({ category: 'BUS', rule: { kind: 'OPERATOR_PERCENT', basisPoints: 800 }, amount: inr(1000), seats: 2, completed: true });
    expect(pct.platformFee).toBe(inr(80));
    const fixed = calculatePlatformFee({ category: 'BUS', rule: { kind: 'OPERATOR_FIXED', amountPerBooking: inr(25) }, amount: inr(1000), seats: 2, completed: true });
    expect(fixed.platformFee).toBe(inr(25));
  });

  it('no fee for uncompleted booking', () => {
    const r = calculatePlatformFee({ category: 'CAR_POOL', rule: DEFAULT_FEE_RULES.CAR_POOL, amount: inr(600), seats: 1, completed: false });
    expect(r.platformFee).toBe(0);
  });

  it('fee never exceeds amount', () => {
    const r = calculatePlatformFee({ category: 'TAXI', rule: DEFAULT_FEE_RULES.TAXI, amount: inr(10), seats: 1, completed: true });
    expect(r.platformFee).toBe(inr(10));
    expect(r.publisherReceives).toBe(0);
  });

  it('preview shows fee before completion', () => {
    const r = previewPlatformFee({ category: 'CAR_POOL', rule: DEFAULT_FEE_RULES.CAR_POOL, amount: inr(600), seats: 1 });
    expect(r.platformFee).toBe(inr(30));
  });

  it('rejects invalid input', () => {
    expect(() => calculatePlatformFee({ category: 'CAR_POOL', rule: DEFAULT_FEE_RULES.CAR_POOL, amount: 1.5, seats: 1, completed: true })).toThrow();
    expect(() => calculatePlatformFee({ category: 'CAR_POOL', rule: DEFAULT_FEE_RULES.CAR_POOL, amount: 100, seats: 0, completed: true })).toThrow();
  });
});
