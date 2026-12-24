import {Button} from '../components/Controls';
import React, { useState, useCallback } from 'react';
import { ActivityIndicator, Text, View, Pressable } from 'react-native';
import { CommonActions, useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useTheme } from '../theme';
import { api } from '../api/client';
import { myBookings, BookingSummary } from '../api/bookings';
import { formatDeparture, rupees } from '../format';
import { bookingLabel, tripLabel } from '../statusLabels';
import { orderTrips } from '../bookingFilter';

export function useTripsTab() {
  const nav = useNavigation();
  return (section: 'My trips' | 'Published' | 'Messages') =>
    nav.dispatch(CommonActions.navigate('Bookings', { section, request: Date.now() }));
}
type Published = {
  id: string;
  origin: string;
  destination: string;
  departsAt: string;
  tripStatus: string;
  bookings: number;
  seats: number;
};
export function TripOverview({ history = false }: { history?: boolean }) {
  const t = useTheme(),
    open = useTripsTab();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [bookings, set] = useState<BookingSummary[]>(),
    [published, list] = useState<Published[]>(),
    [error, fail] = useState(''),
    [version, retry] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      fail('');
      api<Published[]>('/my/bookings/published')
        .then((rows) => {
          if (live) list(history ? rows : rows.slice(0, 2));
        })
        .catch((e) => {
          if (live) fail(e.message);
        });
      if (!history)
        myBookings()
          .then((rows) => {
            if (live) set(orderTrips(rows).slice(0, 3));
          })
          .catch((e) => {
            if (live) fail(e.message);
          });
      return () => {
        live = false;
      };
    }, [history, version]),
  );
  const card = {
    backgroundColor: t.surface,
    borderColor: t.border,
    borderWidth: 1,
    padding: 14,
    borderRadius: 16,
    gap: 5,
  };
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontWeight: '800', fontSize: 19, color: t.text }}>
        {history ? 'Publishing history' : 'My bookings'}
      </Text>
      {error ? (
        <>
          <Text style={{ color: t.text }}>{error}</Text>
          <Button title="Retry" onPress={() => retry((n) => n + 1)} />
        </>
      ) : !(history ? published : bookings) ? (
        <ActivityIndicator />
      ) : null}
      {!history && bookings?.length === 0 && <Text style={{ color: t.sub }}>No passenger bookings yet.</Text>}
      {bookings?.map((b) => (
        <Pressable
          key={b.bookingId}
          style={card}
          accessibilityRole="button"
          onPress={() => nav.navigate('BookingDetail', { bookingId: b.bookingId })}
        >
          <Text style={{ color: t.primary, fontWeight: '700' }}>
            {b.origin} → {b.destination}
          </Text>
          <Text style={{ color: t.text }}>
            {formatDeparture(b.departsAt)} · {rupees(b.payablePaise)}
          </Text>
          <Text style={{ color: t.sub }}>
            {bookingLabel(b.bookingStatus)} · {tripLabel(b.tripStatus)}
          </Text>
        </Pressable>
      ))}
      {!history && !!published?.length && (
        <Text style={{ fontWeight: '700', fontSize: 17, color: t.text }}>My published rides</Text>
      )}
      {history && published?.length === 0 && <Text style={{ color: t.sub }}>No published rides yet.</Text>}
      {published?.map((r) => (
        <View key={r.id} style={card}>
          <Text style={{ color: t.text, fontWeight: '700' }}>
            {r.origin} → {r.destination}
          </Text>
          <Text style={{ color: t.sub }}>
            {formatDeparture(r.departsAt)} · {tripLabel(r.tripStatus)}
          </Text>
          <Text style={{ color: t.text }}>
            {r.bookings} booking(s) · {r.seats} seats offered
          </Text>
        </View>
      ))}
      {!history && (
        <>
          <Button title="All my bookings" onPress={() => open('My trips')} />
          <Button title="Published rides" onPress={() => open('Published')} />
          <Button title="Messages" onPress={() => open('Messages')} />
        </>
      )}
    </View>
  );
}
