export interface LatLng { lat: number; lng: number }

export const PING_MIN_INTERVAL_MS = 2_000;      // faster pings are ignored, not errors (avoids retry storms)
export const MAX_SPEED_KMH = 250;                // implied speed above this = spoofed/garbled fix
export const STALE_AFTER_SECONDS = 120;          // no ping for this long => flagged stale, ETA withheld
export const START_WINDOW_BEFORE_MIN = 60;       // may start sharing this long before departure
export const START_WINDOW_AFTER_HOURS = 12;
export const CLOCK_SKEW_PAST_S = 120;
export const CLOCK_SKEW_FUTURE_S = 30;
export const LOCATION_RETENTION_DAYS = Number(process.env.LOCATION_RETENTION_DAYS ?? 7);

export function haversineKm(a: LatLng, b: LatLng): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export const validLatLng = (lat: unknown, lng: unknown): boolean =>
  typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) &&
  lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
