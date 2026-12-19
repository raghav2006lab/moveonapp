import { Paise, CashbackStatus, Category } from './types';

/** Hard floor for the welcome cashback: a free or tiny booking can never earn it, whatever the campaign says. INR 50. */
export const MIN_WELCOME_BOOKING_PAISE: Paise = 5000;

export interface CashbackCampaign {
  enabled: boolean;
  rewardAmount: Paise; // default 10000 = INR 100
  minBookingValue: Paise;
  eligibleCategories: Category[];
  expiryDays: number | null;
  budgetRemaining: Paise | null;
}

export const DEFAULT_CAMPAIGN: CashbackCampaign = {
  enabled: true,
  rewardAmount: 10000,
  minBookingValue: MIN_WELCOME_BOOKING_PAISE,
  eligibleCategories: ['CAR_POOL', 'TAXI', 'BUS', 'BIKE_POOL', 'OFFICE_COMMUTE'],
  expiryDays: null,
  budgetRemaining: null,
};

export interface UserCashbackState {
  /** True if the user has EVER been granted the welcome reward (any status incl. reversed). */
  hasEverBeenGranted: boolean;
  flaggedDuplicateAccount: boolean;
}

export interface BookingForCashback {
  category: Category;
  amount: Paise;
  paymentStatus: 'PENDING' | 'SUCCESS' | 'FAILED' | 'REFUND_PROCESSING' | 'REFUNDED';
  bookingStatus: 'REQUESTED' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED' | 'NO_SHOW' | 'COMPLETED';
  completionVerified: boolean;
  flaggedFraud: boolean;
  selfBooking: boolean;
}

/** What should the UI show for this user's welcome cashback RIGHT NOW? */
export function evaluateCashback(
  campaign: CashbackCampaign,
  user: UserCashbackState,
  booking: BookingForCashback | null,
): { status: CashbackStatus; reason: string } {
  if (!campaign.enabled) return { status: 'NOT_ELIGIBLE', reason: 'Campaign is not active' };
  if (user.hasEverBeenGranted) return { status: 'NOT_ELIGIBLE', reason: 'Welcome cashback already granted once' };
  if (user.flaggedDuplicateAccount) return { status: 'NOT_ELIGIBLE', reason: 'Under review' };
  if (campaign.budgetRemaining !== null && campaign.budgetRemaining < campaign.rewardAmount)
    return { status: 'NOT_ELIGIBLE', reason: 'Campaign budget exhausted' };
  if (!booking) return { status: 'ELIGIBLE', reason: 'Complete your first paid journey to earn' };

  if (!campaign.eligibleCategories.includes(booking.category))
    return { status: 'NOT_ELIGIBLE', reason: 'Category not eligible' };
  if (booking.amount < Math.max(campaign.minBookingValue, MIN_WELCOME_BOOKING_PAISE))
    return { status: 'NOT_ELIGIBLE', reason: 'Below minimum booking value' };
  if (booking.flaggedFraud || booking.selfBooking)
    return { status: 'NOT_ELIGIBLE', reason: 'Booking under review' };
  if (['CANCELLED', 'REJECTED', 'NO_SHOW'].includes(booking.bookingStatus))
    return { status: 'NOT_ELIGIBLE', reason: 'Booking not completed' };
  if (['REFUND_PROCESSING', 'REFUNDED', 'FAILED'].includes(booking.paymentStatus))
    return { status: 'NOT_ELIGIBLE', reason: 'Booking refunded or payment failed' };

  // Payment success alone NEVER earns cashback.
  const paid = booking.paymentStatus === 'SUCCESS';
  const completed = booking.bookingStatus === 'COMPLETED' && booking.completionVerified;
  if (paid && completed) return { status: 'EARNED', reason: 'Paid and verified complete' };
  if (paid) return { status: 'PENDING_COMPLETION', reason: 'Pending journey completion' };
  return { status: 'ELIGIBLE', reason: 'Payment pending' };
}
