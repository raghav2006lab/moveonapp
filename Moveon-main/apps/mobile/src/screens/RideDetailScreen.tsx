import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { palette, categoryMeta, useTheme } from '../theme';
import { ApiError } from '../api/client';
import { SeatMap, busSeats, createBooking } from '../api/bookings';
import { SeatPicker } from '../components/SeatPicker';
import { FeeBreakdown } from '../components/FeeBreakdown';
import { formatDeparture, rupees } from '../format';
import type { RootStackParamList } from '../navigation/types';

const MAX_SEATS = 6;
const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export function RideDetailScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'RideDetail'>) {
  const t = useTheme();
  const { ride } = route.params;
  const isBus = ride.category === 'BUS';
  const m = categoryMeta[ride.category];
  const maxSeats = Math.max(1, Math.min(MAX_SEATS, ride.availableSeats));
  const [seats, setSeats] = useState(Math.min(route.params.seats, maxSeats));
  const [labels, setLabels] = useState<string[]>([]);
  const [useCashback, setUseCashback] = useState(false);
  const [map, setMap] = useState<SeatMap | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newKey());

  const count = isBus ? labels.length : seats;
  // A new key for a changed order, so the server never replays an older, different one. Same order, same key: a retry is safe.
  useEffect(() => { key.current = newKey(); }, [count, labels.join(','), useCashback]);

  useEffect(() => {
    if (!isBus) return;
    let alive = true;
    busSeats(ride.listingId).then((r) => { if (alive) setMap(r); }).catch((e) => { if (alive) setMapError(e instanceof ApiError ? e.message : 'Could not load the seat map.'); });
    return () => { alive = false; };
  }, [isBus, ride.listingId]);

  const toggle = (l: string) => setLabels((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));

  const book = async () => {
    if (busy || count < 1) return;
    setBusy(true); setError(null);
    try {
      const r = await createBooking({ listingId: ride.listingId, seats: count, seatLabels: isBus ? labels : undefined, applyCashback: useCashback || undefined, idempotencyKey: key.current });
      navigation.replace('BookingDetail', { bookingId: r.bookingId, orderId: r.orderId, payable: r.payable });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
      <View style={{ gap: 4 }}>
        <Text style={{ color: m.color, fontWeight: '700' }}>{m.label}</Text>
        <Text style={{ color: t.text, fontSize: 22, fontWeight: '800' }}>{ride.origin} {'\u2192'} {ride.destination}</Text>
        <Text style={{ color: t.text }}>{formatDeparture(ride.departsAt)}</Text>
        <Text style={{ color: t.sub }}>{ride.verified ? '\u2714 Verified' : 'Not verified'} {'\u00b7'} {ride.rating === null ? 'New' : `\u2605 ${ride.rating.toFixed(1)}`} {'\u00b7'} {ride.availableSeats} seat{ride.availableSeats === 1 ? '' : 's'} left</Text>
        {ride.isDemo ? <Text style={{ color: palette.warningAmber }}>Demo data, not a real ride</Text> : null}
      </View>

      {isBus ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>Choose your seats (up to {MAX_SEATS})</Text>
          {map ? <SeatPicker map={map} selected={labels} max={MAX_SEATS} onToggle={toggle} /> : mapError ? <Text style={{ color: palette.errorCoral }}>{mapError}</Text> : <ActivityIndicator color={palette.deepIndigo} />}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>Seats</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Pressable onPress={() => setSeats(Math.max(1, seats - 1))} accessibilityLabel="Fewer seats" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: t.text, fontSize: 22 }}>{'\u2212'}</Text></Pressable>
            <Text style={{ color: t.text, fontWeight: '700', fontSize: 18 }}>{seats}</Text>
            <Pressable onPress={() => setSeats(Math.min(maxSeats, seats + 1))} accessibilityLabel="More seats" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: t.text, fontSize: 22 }}>+</Text></Pressable>
          </View>
        </View>
      )}

      {count > 0 ? (
        <FeeBreakdown title="Your price" rows={[
          { label: `${rupees(ride.pricePerSeat)} \u00d7 ${count} seat${count === 1 ? '' : 's'}`, amountPaise: ride.pricePerSeat * count, bold: true },
        ]} />
      ) : null}
      <Text style={{ color: t.sub, fontSize: 12 }}>This is the price you pay. No extra fee is added for you. The server works out the final amount when you book.</Text>

      <Pressable onPress={() => setUseCashback(!useCashback)} accessibilityRole="checkbox" accessibilityState={{ checked: useCashback }} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: palette.deepIndigo, backgroundColor: useCashback ? palette.deepIndigo : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {useCashback ? <Text style={{ color: '#fff', fontWeight: '800' }}>{'\u2713'}</Text> : null}
        </View>
        <Text style={{ color: t.text, flex: 1 }}>Use my cashback balance, if I have one</Text>
      </Pressable>

      {error ? <Text accessibilityLiveRegion="polite" style={{ color: palette.errorCoral }}>{error}</Text> : null}

      <Pressable onPress={book} disabled={busy || count < 1} accessibilityRole="button"
        style={({ pressed }) => ({ backgroundColor: palette.deepIndigo, borderRadius: 16, height: 52, alignItems: 'center', justifyContent: 'center', opacity: busy || count < 1 ? 0.5 : pressed ? 0.9 : 1 })}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{count < 1 ? 'Choose a seat' : 'Book and pay'}</Text>}
      </Pressable>
    </ScrollView>
  );
}
