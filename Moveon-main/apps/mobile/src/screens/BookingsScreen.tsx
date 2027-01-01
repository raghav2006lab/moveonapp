import {Preview} from '../theme';
import {useAuth} from '../auth/AuthContext';
import { TripOverview } from '../components/TripOverview';
import { useRoute, CommonActions } from '@react-navigation/native';
import { orderTrips, bookingFilters, BookingFilter, matchesBooking } from '../bookingFilter';
import { RideMessages, RideInbox } from '../components/RideInbox';
import { DriverPanel } from '../components/DriverPanel';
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
import { formatDeparture, rupees } from '../format';
import type { RootStackParamList } from '../navigation/types';

/** Booking, payment and journey are shown as three separate statuses: paid never means the trip is done. */
export function BookingsScreen() {
  const {status}=useAuth(); const guest=status!=='signedIn';
  const trial=React.useContext(Preview);
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [filter, setFilter] = useState<BookingFilter>('All');
  const [tab, setTab] = useState('My trips');
  const params = useRoute().params as { section?: string; request?: number } | undefined;
  React.useEffect(() => {
    if (params?.section && ['My trips', 'Published', 'Messages'].includes(params.section)) {
      setTab(params.section);
      setFilter('All');
    }
  }, [params?.request, params?.section]);
  const [history, setHistory] = useState(false);
  React.useEffect(() => setHistory(false), [params?.request, tab]);
  const unread = React.useContext(RideInbox).reduce((a, c) => a + c.unread, 0);
  const [items, setItems] = useState<BookingSummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!API_CONFIGURED||guest) return;
    setLoading(true);
    setError(null);
    try {
      setItems(orderTrips(await myBookings()));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [guest]);
  useFocusEffect(
    useCallback(() => {
      if (tab === 'My trips') void load();
    }, [load, tab]),
  );

  if(guest && API_CONFIGURED) return <View style={{paddingTop:insets.top+32,padding:22,gap:12,backgroundColor:t.bg,flex:1}}>
    <Text style={{fontSize:26,fontWeight:'800',color:t.text}}>Your trips</Text>
    <Text style={{color:t.sub}}>After you book or publish a ride, your trips and messages will appear here.</Text>
    <Pressable onPress={()=>nav.dispatch(CommonActions.navigate('Explore'))}><Text style={{color:t.primary,paddingVertical:14}}>Explore rides →</Text></Pressable>
  </View>;
  if (!API_CONFIGURED)
    return (
      <ScrollView
        style={{ backgroundColor: t.bg }}
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, gap: 12 }}
      >
        <Text style={{ color: t.text, fontSize: 24, fontWeight: '800' }}>Bookings</Text>
        <Text style={{ color: t.sub, fontSize: 12 }}>{DEMO_LABEL}</Text>
        {demoBookings.map((b) => (
          <View
            key={b.id}
            style={{
              backgroundColor: t.surface,
              borderColor: t.border,
              borderWidth: 1,
              borderRadius: 16,
              padding: 16,
              gap: 6,
            }}
          >
            <Text style={{ color: t.text, fontWeight: '700' }}>{b.route}</Text>
            <Text style={{ color: t.sub }}>{b.when}</Text>
            <Text style={{ color: t.text }}>Booking: {bookingLabel(b.bookingStatus)}</Text>
            <Text style={{ color: t.text }}>Payment: {(trial?'Sandbox · no charge':paymentLabel(b.paymentStatus))}</Text>
            <Text style={{ color: t.text }}>Journey: {(trial&&b.bookingStatus==='COMPLETED'?'Completed':tripLabel(b.tripStatus))}</Text>
          </View>
        ))}
      </ScrollView>
    );

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top + 12 }}>
      <Text style={{ fontSize: 26, fontWeight: '800', color: t.text, paddingHorizontal: 16 }}>Bookings</Text>
      <View
        style={{ flexDirection: 'row', margin: 14, borderRadius: 16, padding: 4, backgroundColor: t.border }}
      >
        {['My trips', 'Published', 'Messages'].map((label) => (
          <Pressable
            key={label}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === label }}
            onPress={() => setTab(label)}
            style={{
              flex: 1,
              justifyContent: 'center',
              alignItems: 'center',
              minHeight: 44,
              borderRadius: 13,
              backgroundColor: tab === label ? t.surface : 'transparent',
            }}
          >
            <Text style={{ color: tab === label ? t.primary : t.text, fontWeight: '700', fontSize: 13 }}>
              {label}
              {label === 'Messages' && unread ? ' · ' + unread : ''}
            </Text>
          </Pressable>
        ))}
      </View>
      {tab !== 'My trips' ? (
        <ScrollView key={tab} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 36 }}>
          {tab === 'Published' ? (
            <>
              <Pressable
                style={{ padding: 14, backgroundColor: t.surface, borderRadius: 14, marginBottom: 12 }}
                onPress={() => setHistory(!history)}
              >
                <Text style={{ color: t.primary, fontWeight: '700' }}>
                  {history ? 'Back to active rides' : 'View publishing history →'}
                </Text>
              </Pressable>
              {history ? <TripOverview history /> : <DriverPanel />}
              <Pressable
                onPress={() => nav.dispatch(CommonActions.navigate('Publish'))}
                style={{ paddingVertical: 18 }}
              >
                <Text style={{ fontWeight: '700', color: t.primary }}>+ Publish a ride</Text>
              </Pressable>
            </>
          ) : (
            <RideMessages />
          )}
        </ScrollView>
      ) : (
        <FlatList
          style={{ backgroundColor: t.bg }}
          contentContainerStyle={{
            paddingTop: 2,
            paddingHorizontal: 16,
            paddingBottom: 32,
            gap: 12,
            flexGrow: 1,
          }}
          ListHeaderComponent={
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {bookingFilters.map((f) => (
                <Pressable
                  key={f}
                  accessibilityRole="button"
                  accessibilityState={{ selected: f === filter }}
                  onPress={() => setFilter(f)}
                  style={{
                    borderRadius: 24,
                    backgroundColor: f === filter ? palette.deepIndigo : t.surface,
                    paddingHorizontal: 13,
                    paddingVertical: 12,
                  }}
                >
                  <Text style={{ fontWeight: '600', color: f === filter ? 'white' : t.text }}>{f}</Text>
                </Pressable>
              ))}
            </ScrollView>
          }
          data={(items ?? []).filter((b) => matchesBooking(b.bookingStatus, filter))}
          keyExtractor={(b) => b.bookingId}
          refreshing={loading && items !== null}
          onRefresh={() => {
            void load();
          }}
          renderItem={({ item: b }) => (
            <View style={{ backgroundColor: t.surface, borderRadius: 16 }}>
              <Pressable
                onPress={() => nav.navigate('BookingDetail', { bookingId: b.bookingId })}
                accessibilityRole="button"
                accessibilityLabel={`${b.origin} to ${b.destination}. ${formatDeparture(b.departsAt)}. ${bookingLabel(b.bookingStatus)}. ${(trial?'Sandbox · no charge':paymentLabel(b.paymentStatus))}.`}
                style={{
                  backgroundColor: t.surface,
                  borderColor: t.border,
                  borderWidth: 1,
                  borderRadius: 16,
                  padding: 16,
                  gap: 4,
                }}
              >
                <Text style={{ color: t.primary, fontWeight: '600' }}>
                  {categoryMeta[b.category].label} · {b.bookingId.slice(-6)}
                </Text>
                <Text style={{ color: t.text, fontWeight: '700', fontSize: 16 }}>
                  {b.origin} {'\u2192'} {b.destination}
                </Text>
                <Text style={{ color: t.sub }}>
                  {formatDeparture(b.departsAt)} {'\u00b7'} {b.seats} seat{b.seats === 1 ? '' : 's'}
                </Text>
                <Text style={{ color: t.primary, fontWeight: '700' }}>{rupees(b.payablePaise)}</Text>
                <Text style={{ color: t.text }}>
                  {bookingLabel(b.bookingStatus)} {'\u00b7'} {(trial?'Sandbox · no charge':paymentLabel(b.paymentStatus))} {'\u00b7'}{' '}
                  {(trial&&b.bookingStatus==='COMPLETED'?'Completed':tripLabel(b.tripStatus))}
                </Text>
              </Pressable>
              {b.bookingStatus === 'CONFIRMED' && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => nav.navigate('Chat', { bookingId: b.bookingId })}
                  style={{ padding: 14 }}
                >
                  <Text style={{ color: t.primary, fontWeight: '700' }}>Message driver →</Text>
                </Pressable>
              )}
            </View>
          )}
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator style={{ marginTop: 32 }} color={palette.deepIndigo} />
            ) : error ? (
              <View style={{ gap: 12, alignItems: 'flex-start' }}>
                <Text accessibilityLiveRegion="polite" style={{ color: t.danger }}>
                  {error}
                </Text>
                <Pressable
                  onPress={() => {
                    void load();
                  }}
                  accessibilityRole="button"
                  style={{
                    minHeight: 44,
                    justifyContent: 'center',
                    paddingHorizontal: 16,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: t.border,
                  }}
                >
                  <Text style={{ color: t.text, fontWeight: '700' }}>Try again</Text>
                </Pressable>
              </View>
            ) : items ? (
              <View style={{ padding: 18, gap: 12, backgroundColor: t.surface, borderRadius: 16 }}>
                <Text style={{ color: t.sub }}>
                  {filter === 'All'
                    ? 'No passenger bookings yet.'
                    : 'No ' + filter.toLowerCase() + ' bookings.'}
                </Text>
                <Pressable onPress={() => nav.dispatch(CommonActions.navigate('Explore'))}>
                  <Text style={{ color: t.primary, fontWeight: '700', paddingVertical: 12 }}>
                    Explore available rides →
                  </Text>
                </Pressable>
              </View>
            ) : null
          }
        />
      )}
    </View>
  );
}
