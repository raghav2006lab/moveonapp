export const bookingFilters = ['All', 'Active', 'Completed', 'Cancelled'] as const;
export type BookingFilter = (typeof bookingFilters)[number];
export function matchesBooking(status: string, filter: BookingFilter) {
  if (filter === 'All') return true;
  if (filter === 'Completed') return status === 'COMPLETED';
  if (filter === 'Active') return ['REQUESTED', 'CONFIRMED'].includes(status);
  return ['CANCELLED', 'REJECTED', 'NO_SHOW'].includes(status);
}

export function orderTrips<T extends { bookingStatus: string; departsAt: string }>(rows: T[]) {
  return [...rows].sort((a, b) => {
    const active = matchesBooking(a.bookingStatus, 'Active');
    if (active !== matchesBooking(b.bookingStatus, 'Active')) return active ? -1 : 1;
    return (Date.parse(a.departsAt) - Date.parse(b.departsAt)) * (active ? 1 : -1);
  });
}
