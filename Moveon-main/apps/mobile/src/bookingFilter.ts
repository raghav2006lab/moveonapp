export const bookingFilters = ['All', 'Active', 'Completed', 'Cancelled'] as const;
export type BookingFilter = (typeof bookingFilters)[number];
export function matchesBooking(status: string, filter: BookingFilter) {
  if (filter === 'All') return true;
  if (filter === 'Completed') return status === 'COMPLETED';
  if (filter === 'Active') return ['REQUESTED', 'CONFIRMED'].includes(status);
  return ['CANCELLED', 'REJECTED', 'NO_SHOW'].includes(status);
}
