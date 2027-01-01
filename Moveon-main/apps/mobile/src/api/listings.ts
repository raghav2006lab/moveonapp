import { api } from './client';
import type { CategoryKey } from '../theme';
import type { Place } from '../places';

/** One search result. Prices are in paise. */
export interface Ride {
  transport?:string;
  vehiclePhoto?:string;
  ac?: boolean;
  departures?: { id: string; at: string }[];
  listingId: string;
  boarding?: string;
  alighting?: string;
  category: CategoryKey;
  origin: string;
  destination: string;
  departsAt: string;
  pricePerSeat: number;
  availableSeats: number;
  totalSeats?: number;
  allowsFullVehicle: boolean;
  rating: number | null;
  verified: boolean;
  pickupDistanceKm: number | null;
  dropDistanceKm: number | null;
  isDemo: boolean;
}

export type SortKey = 'best' | 'price' | 'earliest' | 'rating' | 'detour';

export interface RideQuery {
  ac?: boolean;
  kind?: string;
  weekdays?: number[];
  maxPrice?: number;
  from: Place;
  to: Place;
  seats: number;
  category?: CategoryKey;
  date?: string;
  startMinute?: number;
  endMinute?: number;
  sort: SortKey;
  verifiedOnly: boolean;
  radiusKm: number;
}

export function searchRides(q: RideQuery): Promise<Ride[]> {
  const parts: Record<string, string> = {
    fromLat: String(q.from.lat),
    fromLng: String(q.from.lng),
    toLat: String(q.to.lat),
    toLng: String(q.to.lng),
    seats: String(q.seats),
    sort: q.sort,
    radiusKm: String(q.radiusKm),
    limit: '30',
  };
  if (q.ac) parts.ac = 'true';
  if (q.kind) parts.kind = q.kind;
  if (q.weekdays?.length) parts.weekdays = q.weekdays.join(',');
  if (q.maxPrice) parts.maxPrice = String(q.maxPrice);
  if (q.category) parts.category = q.category;
  if (q.startMinute !== undefined) parts.startMinute = String(q.startMinute);
  if (q.endMinute !== undefined) parts.endMinute = String(q.endMinute);
  if (q.date) parts.date = q.date;
  if (q.verifiedOnly) parts.verifiedOnly = 'true';
  const qs = Object.keys(parts)
    .map((k) => `${k}=${encodeURIComponent(parts[k])}`)
    .join('&');
  return api<Ride[]>(`/search?${qs}`);
}
