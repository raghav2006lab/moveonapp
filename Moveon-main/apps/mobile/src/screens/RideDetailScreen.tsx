import {Image as VehicleImage} from 'react-native';
import { Preview } from '../theme';
import { useAuth } from '../auth/AuthContext';
import { PersonalInfo } from '../components/RideSetup';
import { RouteActions } from '../components/RouteActions';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { palette, categoryMeta, useTheme } from '../theme';
import { api, ApiError } from '../api/client';
import { SeatMap, busSeats, createBooking } from '../api/bookings';
import { SeatPicker } from '../components/SeatPicker';
import { FeeBreakdown } from '../components/FeeBreakdown';
import { formatDeparture, rupees } from '../format';
import type { RootStackParamList } from '../navigation/types';

const MAX_SEATS = 6;
const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export function RideDetailScreen({
  navigation,
  route,
}: NativeStackScreenProps<RootStackParamList, 'RideDetail'>) {
  const { status, promptLogin } = useAuth();
  const guest = status !== 'signedIn';
  const trial = React.useContext(Preview);
  const t = useTheme();
  const [ride, refresh] = useState(route.params.ride);
  const [checked, check] = useState(false);
  useEffect(() => {
    if (guest) return;
    let live = true;
    api<typeof ride>(
      '/ride-summary?id=' +
        ride.listingId +
        '&boarding=' +
        (ride.boarding || '') +
        '&alighting=' +
        (ride.alighting || ''),
    )
      .then((r) => {
        if (live) {
          refresh(r);
          check(true);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [guest, ride.listingId]);
  const isBus = ride.category === 'BUS';
  const m = categoryMeta[ride.category];
  const maxSeats = Math.max(1, Math.min(MAX_SEATS, ride.availableSeats));
  const [seats, setSeats] = useState(Math.min(route.params.seats, maxSeats));
  const [labels, setLabels] = useState<string[]>([]);
  const [useCashback, setUseCashback] = useState(false);
  const [map, setMap] = useState<SeatMap | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [complete, ready] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newKey());

  const [whole, setWhole] = useState(false);
  const [balance, setBalance] = useState<number>();
  const exclusive =
    ride.category === 'TAXI' &&
    ride.allowsFullVehicle &&
    ride.availableSeats === ride.totalSeats &&
    ride.availableSeats <= 10;
  const count = isBus ? labels.length : whole ? ride.availableSeats : seats;
  const [dates, selectDates] = useState<string[]>([]);
  const gross = count * ride.pricePerSeat * (1 + dates.length);
  const discount = useCashback ? Math.min(balance ?? 0, Math.max(0, gross - 100)) : 0;
  useEffect(() => {
    let mounted = true;
    if (!guest && !ride.isDemo)
      api<{ available: number }>('/wallet')
        .then((w) => {
          if (mounted) setBalance(w.available);
        })
        .catch(() => {
          /* Payment can proceed without wallet redemption. */
        });
    return () => {
      mounted = false;
    };
  }, [guest, ride.listingId, ride.isDemo]);
  // A new key for a changed order, so the server never replays an older, different one. Same order, same key: a retry is safe.
  useEffect(() => {
    key.current = newKey();
  }, [count, labels.join(','), whole, useCashback, dates.join(',')]);

  useEffect(() => {
    if (guest || !isBus) return;
    let alive = true;
    busSeats(ride.listingId)
      .then((r) => {
        if (alive) setMap(r);
      })
      .catch((e) => {
        if (alive) setMapError(e instanceof ApiError ? e.message : 'Could not load the seat map.');
      });
    return () => {
      alive = false;
    };
  }, [guest, isBus, ride.listingId]);

  const toggle = (l: string) =>
    setLabels((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));

  const book = async () => {
    if (guest) return promptLogin(true);
    if (!checked || !complete || busy || count < 1) return;
    setBusy(true);
    setError(null);
    try {
      const r = await createBooking({
        extraDates: dates,
        listingId: ride.listingId,
        boarding: ride.boarding,
        alighting: ride.alighting,
        seats: count,
        fullVehicle: whole || undefined,
        seatLabels: isBus ? labels : undefined,
        applyCashback: useCashback || undefined,
        idempotencyKey: key.current,
      });
      if (dates.length)
        Alert.alert(
          'Commute confirmed',
          String(dates.length + 1) + ' trips are now in My Rides. Each can be cancelled separately.',
        );
      navigation.replace('BookingDetail', { bookingId: r.bookingId });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}
    >
      {!!ride.vehiclePhoto && <VehicleImage source={{uri:ride.vehiclePhoto}} style={{height:210,width:'100%',borderRadius:16}} resizeMode="contain"/>}
      {!!ride.transport && <Text style={{color:t.text,fontSize:19,fontWeight:'700'}}>{ride.transport}</Text>}
      {!guest && <RouteActions ride={ride} seats={count || route.params.seats} />}
      {!!(ride.boarding || ride.alighting) && (
        <Text style={{ color: t.primary }}>
          Intermediate stop · Full listed fare applies. Time shown is the driver’s initial departure. Confirm
          the meeting time in chat.
        </Text>
      )}
      <View style={{ gap: 4 }}>
        <Text style={{ color: t.dark ? t.primary : m.color, fontWeight: '700' }}>{m.label}</Text>
        <Text style={{ color: t.text, fontSize: 22, fontWeight: '800' }}>
          {ride.origin} {'\u2192'} {ride.destination}
        </Text>
        <Text style={{ color: t.text }}>{formatDeparture(ride.departsAt)}</Text>
        <Text style={{ color: t.sub }}>
          {ride.verified ? '\u2714 Verified' : 'Not verified'} {'\u00b7'}{' '}
          {ride.rating === null ? 'New' : `\u2605 ${ride.rating.toFixed(1)}`} {'\u00b7'} {ride.availableSeats}{' '}
          seat{ride.availableSeats === 1 ? '' : 's'} left
        </Text>
        {ride.isDemo ? <Text style={{ color: t.sub }}>Demo data, not a real ride</Text> : null}
      </View>

      {exclusive && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: whole }}
          disabled={busy}
          onPress={() => setWhole(!whole)}
          style={{ padding: 14, backgroundColor: t.surface, borderRadius: 12 }}
        >
          <Text style={{ color: t.text }}>
            {whole ? '☑' : '☐'} Book the whole taxi · {rupees(ride.pricePerSeat * ride.availableSeats)}
          </Text>
        </Pressable>
      )}
      {whole ? (
        <Text style={{ color: t.text }}>All {count} passenger seats reserved for your group</Text>
      ) : isBus && guest ? (
        <Text style={{ color: t.sub }}>Choose your bus seats after signing in.</Text>
      ) : isBus ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>
            Choose your seats (up to {MAX_SEATS})
          </Text>
          {map ? (
            <SeatPicker map={map} selected={labels} max={MAX_SEATS} onToggle={toggle} />
          ) : mapError ? (
            <Text style={{ color: t.danger }}>{mapError}</Text>
          ) : (
            <ActivityIndicator color={palette.deepIndigo} />
          )}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>Seats</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Pressable
              onPress={() => setSeats(Math.max(1, seats - 1))}
              accessibilityLabel="Fewer seats"
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ color: t.text, fontSize: 22 }}>{'\u2212'}</Text>
            </Pressable>
            <Text style={{ color: t.text, fontWeight: '700', fontSize: 18 }}>{seats}</Text>
            <Pressable
              onPress={() => setSeats(Math.min(maxSeats, seats + 1))}
              accessibilityLabel="More seats"
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ color: t.text, fontSize: 22 }}>+</Text>
            </Pressable>
          </View>
        </View>
      )}

      {ride.category === 'OFFICE_COMMUTE' && !!ride.departures?.length && (
        <View style={{ gap: 6 }}>
          <Text style={{ color: t.text, fontWeight: '700', fontSize: 17 }}>Repeat this commute</Text>
          <Text style={{ color: t.sub }}>
            Choose extra dates. Each day appears separately in My Rides. If any date is full, none are booked.
          </Text>
          {ride.departures
            .filter((d) => d.id !== ride.listingId)
            .map((d) => (
              <Pressable
                key={d.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: dates.includes(d.id) }}
                disabled={busy}
                style={{ minHeight: 48, padding: 12, backgroundColor: t.surface, borderRadius: 12 }}
                onPress={() => {
                  setUseCashback(false);
                  selectDates((old) => (old.includes(d.id) ? old.filter((x) => x !== d.id) : [...old, d.id]));
                }}
              >
                <Text style={{ color: dates.includes(d.id) ? t.primary : t.text }}>
                  {dates.includes(d.id) ? '✓  ' : '＋  '}
                  {formatDeparture(d.at)}
                </Text>
              </Pressable>
            ))}
        </View>
      )}
      {count > 0 ? (
        <FeeBreakdown
          title={dates.length ? dates.length + 1 + ' departures · total' : 'Your price'}
          rows={[
            {
              label: `${rupees(ride.pricePerSeat)} \u00d7 ${count} seat${count === 1 ? '' : 's'}`,
              amountPaise: gross,
              bold: !discount,
            },
            ...(discount
              ? [
                  { label: 'Cashback', amountPaise: discount, negative: true },
                  { label: 'Estimated payment', amountPaise: gross - discount, bold: true },
                ]
              : []),
          ]}
        />
      ) : null}
      <Text style={{ color: t.sub, fontSize: 12 }}>
        {trial
          ? 'Test booking · A non-payable QR will appear after drop-off.'
          : 'Pay at drop-off. No-shows and unannounced cancellations may incur ₹20–30 after review.'}
      </Text>

      {!guest && (
        <>
          {!trial && (
            <Pressable
              disabled={busy || !balance || dates.length > 0}
              onPress={() => setUseCashback(!useCashback)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: useCashback }}
              style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 }}
            >
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 6,
                  borderWidth: 2,
                  borderColor: palette.deepIndigo,
                  backgroundColor: useCashback ? palette.deepIndigo : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {useCashback ? <Text style={{ color: '#fff', fontWeight: '800' }}>{'\u2713'}</Text> : null}
              </View>
              <Text style={{ color: t.text, flex: 1 }}>
                {balance === undefined
                  ? 'Cashback balance unavailable'
                  : 'Use cashback · ' + rupees(balance) + ' available'}
              </Text>
            </Pressable>
          )}

          <PersonalInfo ready={ready} />
        </>
      )}
      {error ? (
        <Text accessibilityLiveRegion="polite" style={{ color: t.danger }}>
          {error}
        </Text>
      ) : null}

      <Pressable
        onPress={book}
        disabled={!guest && (!checked || !complete || busy || count < 1)}
        accessibilityRole="button"
        style={({ pressed }) => ({
          backgroundColor: palette.deepIndigo,
          borderRadius: 16,
          height: 52,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: !guest && (!checked || !complete || busy || count < 1) ? 0.5 : pressed ? 0.9 : 1,
        })}
      >
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>
            {guest
              ? 'Book this ride'
              : !checked
                ? 'Checking availability…'
                : !complete
                  ? 'Complete your profile to book'
                  : count < 1
                    ? 'Choose a seat'
                    : trial
                      ? 'Confirm test booking'
                      : 'Book · pay after ride'}
          </Text>
        )}
      </Pressable>
    </ScrollView>
  );
}
