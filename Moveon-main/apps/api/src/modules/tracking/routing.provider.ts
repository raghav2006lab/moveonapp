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

type Directions = { distance: number; duration: number; geometry: { coordinates: number[][] } };
export class MapboxRoutingProvider implements RoutingProvider {
  readonly name = 'mapbox-driving-traffic';
  private pending = new Map<string, Promise<Directions>>();
  private directions(from: LatLng, to: LatLng) {
    const points = from.lng + ',' + from.lat + ';' + to.lng + ',' + to.lat;
    const existing = this.pending.get(points);
    if (existing) return existing;
    const url = new URL('https://api.mapbox.com/directions/v5/mapbox/driving-traffic/' + points);
    url.search = new URLSearchParams({ access_token: process.env.MAPBOX_TOKEN!, geometries:'geojson', overview:'simplified' }).toString();
    const result = fetch(url,{signal:AbortSignal.timeout(5000)}).then(async response => {
      if (!response.ok) throw new Error('Directions unavailable');
      const plan = (await response.json() as {routes: Directions[]}).routes[0];
      if (!plan || !Number.isFinite(plan.duration) || !Number.isFinite(plan.distance)) throw new Error('No route');
      return plan;
    }).finally(() => this.pending.delete(points));
    this.pending.set(points,result);
    return result;
  }
  async eta(from: LatLng, to: LatLng) {
    const r = await this.directions(from,to);
    return { distanceMeters: Math.round(r.distance), durationSeconds: Math.round(r.duration) };
  }
  async route(from: LatLng, to: LatLng) {
    const r = await this.directions(from,to);
    return r.geometry.coordinates.map(([lng,lat]) => ({lat,lng}));
  }
}
