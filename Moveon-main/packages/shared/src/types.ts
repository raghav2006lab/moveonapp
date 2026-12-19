/** Money is ALWAYS integer paise (1 INR = 100 paise) to avoid float errors. */
export type Paise = number;

export const inr = (rupees: number): Paise => Math.round(rupees * 100);
export const toRupees = (p: Paise): number => p / 100;

export type Category = 'CAR_POOL' | 'TAXI' | 'BUS' | 'BIKE_POOL' | 'OFFICE_COMMUTE';

export type BookingStatus = 'REQUESTED' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED' | 'NO_SHOW' | 'COMPLETED';
export type PaymentStatus = 'PENDING' | 'SUCCESS' | 'FAILED' | 'REFUND_PROCESSING' | 'REFUNDED';
export type TripStatus = 'SCHEDULED' | 'STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type SettlementStatus = 'NOT_DUE' | 'PENDING' | 'AVAILABLE' | 'PAID' | 'ADJUSTED';

export type CashbackStatus =
  | 'NOT_ELIGIBLE'
  | 'ELIGIBLE'
  | 'PENDING_COMPLETION'
  | 'EARNED'
  | 'USED'
  | 'EXPIRED'
  | 'REVERSED';

export type VerificationStatus = 'NOT_SUBMITTED' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED';
