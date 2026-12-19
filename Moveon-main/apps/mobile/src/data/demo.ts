/**
 * DEMO DATA ONLY — not real inventory or real people.
 * Real availability must come from the API; never present these as live seats.
 */
export const DEMO_LABEL = 'Demo data';

export const demoRoutes = [
  { id: 'r1', from: 'Hisar', to: 'Delhi', category: 'CAR_POOL' as const, price: 600 },
  { id: 'r2', from: 'Hisar', to: 'Chandigarh', category: 'TAXI' as const, price: 500 },
  { id: 'r3', from: 'Rohtak', to: 'Gurugram', category: 'OFFICE_COMMUTE' as const, price: 180 },
];

export const demoRides = [
  { id: 'd1', publisher: 'Demo Publisher A', verified: true, from: 'Hisar', to: 'Delhi', time: '06:30', seats: 3, price: 600, rating: 4.8, category: 'CAR_POOL' as const },
  { id: 'd2', publisher: 'Demo Driver B', verified: true, from: 'Hisar', to: 'Chandigarh', time: '07:15', seats: 2, price: 500, rating: 4.6, category: 'TAXI' as const },
  { id: 'd3', publisher: 'Demo Rider C', verified: false, from: 'Hisar', to: 'Sirsa', time: '08:00', seats: 1, price: 200, rating: 4.4, category: 'BIKE_POOL' as const },
];

export const demoBookings = [
  { id: 'b1', route: 'Hisar → Delhi', when: 'Tomorrow, 06:30', bookingStatus: 'CONFIRMED', paymentStatus: 'SUCCESS', tripStatus: 'SCHEDULED' },
];
