export interface Point { lat: number; lng: number }

export interface MapsProvider {
  /** Minutes to travel between two points, or null if unknown. */
  etaMinutes(from: Point, to: Point): Promise<number | null>;
}
export const MAPS_PROVIDER = 'MAPS_PROVIDER';

/**
 * API SLOT: maps.
 * Add a class that calls your maps service (key from MAPS_API_KEY) and register it in live.module.ts.
 * Until then no ETA is shown; never guess one.
 */
export class NoMapsProvider implements MapsProvider {
  async etaMinutes(): Promise<number | null> {
    return null;
  }
}
