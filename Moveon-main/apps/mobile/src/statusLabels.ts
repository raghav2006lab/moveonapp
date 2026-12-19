const BOOKING: Record<string, string> = {
  REQUESTED: 'Not confirmed yet', CONFIRMED: 'Confirmed', CANCELLED: 'Cancelled', COMPLETED: 'Journey completed', REJECTED: 'Rejected', NO_SHOW: 'No-show',
};
const PAYMENT: Record<string, string> = {
  PENDING: 'Payment pending', SUCCESS: 'Paid', FAILED: 'Payment failed', REFUND_PROCESSING: 'Refund processing', REFUNDED: 'Refunded',
};
const TRIP: Record<string, string> = {
  SCHEDULED: 'Not started', STARTED: 'Started', IN_PROGRESS: 'On the way', COMPLETED: 'Finished', CANCELLED: 'Cancelled',
};

/** Plain words for the three separate statuses. Unknown values are shown as they are, never hidden. */
export const bookingLabel = (s: string) => BOOKING[s] ?? s;
export const paymentLabel = (s: string) => PAYMENT[s] ?? s;
export const tripLabel = (s: string) => TRIP[s] ?? s;
