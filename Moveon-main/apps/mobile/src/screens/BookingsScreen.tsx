import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { categoryMeta, palette, useTheme } from '../theme';
import { API_CONFIGURED } from '../config';
import { ApiError } from '../api/client';
import { BookingSummary, myBookings } from '../api/bookings';
import { demoBookings, DEMO_LABEL } from '../data/demo';
import { bookingLabel, paymentLabel, tripLabel } from '../statusLabels';
import { formatDeparture } from '../format';
import type { RootStackParamList } from '../navigation/types';

/** Booking, payment and journey are shown as three separate statuses: paid never means the trip is done. */
export function BookingsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [items, setItems] = useState<BookingSummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!API_CONFIGURED) return;
    setLoading(true); setError(null);
    try { setItems(await myBookings()); } catch (e) { setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'); } finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (!API_CONFIGURED)
    return (
      <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, gap: 12 }}>
        <Text style={{ color: t.text, fontSize: 24, fontWeight: '800' }}>Bookings</Text>
        <Text style={{ color: t.sub, fontSize: 12 }}>{DEMO_LABEL}</Text>
        {demoBookings.map((b) => (
          <View key={b.id} style={{ backgroundColor: t.surface, borderColor: t.border, borderWidth: 1, borderRadius: 16, padding: 16, gap: 6 }}>
            <Text style={{ color: t.text, fontWeight: '700' }}>{b.route}</Text>
            <Text style={{ color: t.sub }}>{b.when}</Text>
            <Text style={{ color: t.text }}>Booking: {bookingLabel(b.bookingStatus)}</Text>
            <Text style={{ color: t.text }}>Payment: {paymentLabel(b.paymentStatus)}</Text>
            <Text style={{ color: t.text }}>Journey: {tripLabel(b.tripStatus)}</Text>
          </View>
        ))}
      </ScrollView>
    );

  return (
    <FlatList
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 32, gap: 12, flexGrow: 1 }}
      data={items ?? []} keyExtractor={(b) => b.bookingId}
      refreshing={loading && items !== null} onRefresh={() => { void load(); }}
      ListHeaderComponent={<Text style={{ color: t.text, fontSize: 24, fontWeight: '800', marginBottom: 4 }}>Bookings</Text>}
      renderItem={({ item: b }) => (
        <Pressable onPress={() => nav.navigate('BookingDetail', { bookingId: b.bookingId })} accessibilityRole="button"
          accessibilityLabel={`${b.origin} to ${b.destination}. ${formatDeparture(b.departsAt)}. ${bookingLabel(b.bookingStatus)}. ${paymentLabel(b.paymentStatus)}.`}
          style={{ backgroundColor: t.surface, borderColor: categoryMeta[b.category].color, borderWidth: 1.5, borderRadius: 16, padding: 16, gap: 4 }}>
          <Text style={{ color: t.text, fontWeight: '700', fontSize: 16 }}>{b.origin} {'\u2192'} {b.destination}</Text>
          <Text style={{ color: t.sub }}>{formatDeparture(b.departsAt)} {'\u00b7'} {b.seats} seat{b.seats === 1 ? '' : 's'}</Text>
          <Text style={{ color: t.text }}>{bookingLabel(b.bookingStatus)} {'\u00b7'} {paymentLabel(b.paymentStatus)} {'\u00b7'} {tripLabel(b.tripStatus)}</Text>
        </Pressable>
      )}
      ListEmptyComponent={
        loading ? <ActivityIndicator style={{ marginTop: 32 }} color={palette.deepIndigo} />
        : error ? (
          <View style={{ gap: 12, alignItems: 'flex-start' }}>
            <Text accessibilityLiveRegion="polite" style={{ color: palette.errorCoral }}>{error}</Text>
            <Pressable onPress={() => { void load(); }} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: t.border }}><Text style={{ color: t.text, fontWeight: '700' }}>Try again</Text></Pressable>
          </View>
        ) : items ? <Text style={{ color: t.sub }}>No bookings yet. Search for a ride on Home and your bookings will show here.</Text> : null
      }
    />
  );
}
