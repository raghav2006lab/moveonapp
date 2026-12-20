import { api } from './client';
import type { CategoryKey } from '../theme';

export interface BookingSummary {
  bookingId: string;
  category: CategoryKey;
  origin: string;
  destination: string;
  departsAt: string;
  seats: number;
  bookingStatus: string;
  paymentStatus: string;
  tripStatus: string;
  basePaise: number;
  cashbackPaise: number;
  payablePaise: number;
}

export interface BookingDetail extends BookingSummary {
  listingId: string; from: import("../places").Place; to: import("../places").Place;
  fullVehicle: boolean;
  boarded: boolean;
  ownerName: string;
  seatLabels: string[];
  refund: { status: string; amountPaise: number } | null;
}

/** Without orderId the server remembered an earlier identical request (replay). */
export interface NewBooking { bookingId: string; payable: number; orderId?: string; replay: boolean }

export interface SeatCell { label: string; deck: 1 | 2; row: number; col: number; kind: 'SEAT' | 'SLEEPER' }
export interface SeatMap { layout: SeatCell[] | null; seats: { label: string; state: 'AVAILABLE' | 'BOOKED' | 'UNAVAILABLE' }[] }

/** The price is never sent: the server works it out from the listing. */
export const createBooking = (b: { listingId: string; seats: number; fullVehicle?: boolean; seatLabels?: string[]; applyCashback?: boolean; idempotencyKey: string }) =>
  api<NewBooking>('/checkout/bookings', { method: 'POST', body: b });
export const retryPayment = (id: string) => api<{ bookingId: string; orderId: string }>(`/checkout/bookings/${id}/retry-payment`, { method: 'POST' });
export const cancelBooking = (id: string) => api<{ cancelled: boolean; refundId: string | null }>(`/bookings/${id}/cancel`, { method: 'POST' });
export const myBookings = () => api<BookingSummary[]>('/my/bookings');
export const bookingDetail = (id: string) => api<BookingDetail>(`/my/bookings/${id}`);
export const busSeats = (listingId: string) => api<SeatMap>(`/bus/listings/${listingId}/seats`);
