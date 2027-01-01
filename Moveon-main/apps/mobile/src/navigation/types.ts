import type { CategoryKey } from '../theme';
import type { Place } from '../places';
import type { Ride } from '../api/listings';

export type RootStackParamList = {
  Chat: { bookingId: string };
  Assistant: undefined;
  Tabs: { screen: 'Profile' | 'Publish' | 'Bookings' } | undefined;
  Results: {
    from: Place;
    to: Place;
    passengers: number;
    category?: CategoryKey;
    day?: string;
    date?: string;
    returnDate?: string;
    weekdays?: number[];
    startMinute?: number;
    endMinute?: number;
    sort?: 'earliest' | 'price' | 'rating';
    verifiedOnly?: boolean;
  };
  RideDetail: { ride: Ride; seats: number };
  BookingDetail: { bookingId: string; orderId?: string; payable?: number };
};
