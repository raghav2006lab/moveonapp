import { LatLng, haversineKm } from './tracking.rules';

/**
 * SLOT: maps / routing provider (route geometry + traffic-aware ETA). Implement this interface with the chosen
 * provider (Google Directions, Mapbox, Ola Maps, OSRM, ...) and bind it to ROUTING_PROVIDER in TrackingModule.
 * Provider failures must not break the live feed: the caller treats an error as "ETA unavailable".
 */
export interface RoutingProvider {
  readonly name: string;
  eta(from: LatLng, to: LatLng): Promise<{ distanceMeters: number; durationSeconds: number }>;
  route(from: LatLng, to: LatLng): Promise<LatLng[]>;
}
export const ROUTING_PROVIDER = 'ROUTING_PROVIDER';

/**
 * Dev stand-in: straight-line distance x road factor at a flat average speed. This is an ESTIMATE, labelled as such
 * in every response (etaSource), and the route is a straight two-point line, not a road route.
 */
export class DevRoutingProvider implements RoutingProvider {
  readonly name = 'dev-straight-line-estimate';
  async eta(from: LatLng, to: LatLng) {
    const km = haversineKm(from, to) * 1.3;
    return { distanceMeters: Math.round(km * 1000), durationSeconds: Math.round((km / 30) * 3600) };
  }
  async route(from: LatLng, to: LatLng) {
    return [from, to];
  }
}
