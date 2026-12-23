import type { Ride, RideQuery } from '../api/listings';
import type { Trip } from './trip';

export function queryFor(trip: Trip): RideQuery {
  const { from, to, date, category, seats, time } = trip;
  return {
    from,
    to,
    date,
    category: category === 'ANY' ? undefined : category,
    seats,
    startMinute: time.start,
    endMinute: time.end,
    sort: trip.cheapest ? 'price' : 'earliest',
    radiusKm: 25,
    verifiedOnly: false,
  };
}

export function shortlist(trip: Trip, rides: Ride[], live: boolean) {
  const { time, date, category, seats, budgetPaise } = trip;
  const results = rides.filter((ride) => {
    const instant = new Date(Date.parse(ride.departsAt) + 19800000);
    const minute = instant.getUTCHours() * 60 + instant.getUTCMinutes();
    return (
      Number.isFinite(+instant) &&
      instant.toISOString().slice(0, 10) === date &&
      minute >= time.start &&
      minute < time.end &&
      (category === 'ANY' || ride.category === category) &&
      ride.availableSeats >= seats &&
      !(ride.category === 'BIKE_POOL' && seats > 1) &&
      (budgetPaise === undefined || ride.pricePerSeat * seats <= budgetPaise) &&
      (!live || !ride.isDemo)
    );
  });
  return results.sort(
    (a, b) =>
      (trip.cheapest ? a.pricePerSeat - b.pricePerSeat : 0) || Date.parse(a.departsAt) - Date.parse(b.departsAt),
  );
}
