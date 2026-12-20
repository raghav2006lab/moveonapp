import type { CategoryKey } from '../theme';
import type { Place } from '../places';
import type { Ride } from '../api/listings';

export type RootStackParamList = {
  Assistant: undefined;
  Tabs: undefined;
  Results: { from: Place; to: Place; passengers: number; category?: CategoryKey };
  RideDetail: { ride: Ride; seats: number };
  BookingDetail: { bookingId: string; orderId?: string; payable?: number };
};
