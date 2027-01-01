import { Weekdays } from '../components/JourneySearch';
import { RoutePreview } from '../components/RoutePreview';
import { useAuth } from '../auth/AuthContext';
import { Button } from '../components/Controls';
import { useTripsTab } from '../components/TripOverview';
import { useFocusEffect } from '@react-navigation/native';
import { DeparturePicker } from '../components/DeparturePicker';
import { formatDeparture } from '../format';
const nextHour = () => new Date(Math.ceil((Date.now() + 3600000) / 60000) * 60000);
import React, { useMemo, useState } from 'react';
import { api, ApiError } from '../api/client';
import { API_CONFIGURED } from '../config';
import { PersonalInfo, Vehicles } from '../components/RideSetup';
import { PlaceField } from '../components/SearchCard';
import { allowLocation } from '../components/MapPin';
import { Place, CITIES } from '../places';
import { Alert, ScrollView, View, Text, TextInput, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Preview, useTheme, palette, categoryMeta, CategoryKey } from '../theme';
import { FeeBreakdown } from '../components/FeeBreakdown';
import { previewPlatformFee, inr } from '@moveon/shared';

const publishable: Exclude<CategoryKey, 'BUS'>[] = ['CAR_POOL', 'TAXI', 'OFFICE_COMMUTE'];

export function PublishScreen() {
  const { status, promptLogin } = useAuth();
  const guest = status !== 'signedIn';
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const trial = React.useContext(Preview);
  const [cat, setCat] = useState<Exclude<CategoryKey, 'BUS'>>('CAR_POOL');
  const [days, week] = useState<number[]>([1, 2, 3, 4, 5]);
  const [exclusive, setExclusive] = useState(false);
  const [amount, setAmount] = useState('');
  const [capacity, cap] = useState(1);
  const open = useTripsTab();
  const [seats, setSeats] = useState(1);

  type Options = {
    cities: { id: string; name: string; state: string; category: string }[];
    vehicles: { id: string; label: string; type: string; commercial: boolean }[];
  };
  const [options, setOptions] = useState<Options>();
  const [cityId, city] = useState('');
  const [vehicleId, vehicle] = useState('');
  const [stops, via] = useState<(Place | null)[]>([]);
  const [origin, pick] = useState<Place | null>(null);
  const [target, drop] = useState<Place | null>(null);
  const [complete, ready] = useState(false);
  const [departure, depart] = useState(nextHour);
  const [busy, setBusy] = useState(false);

  const load = () =>
    api<Options>('/listings/options')
      .then(setOptions)
      .catch(() => Alert.alert('Could not load cities and vehicles'));
  useFocusEffect(
    React.useCallback(() => {
      if (API_CONFIGURED) void load();
    }, [guest]),
  );

  const cities = options?.cities.filter((c) => c.category === cat) ?? [];
  async function publish() {
    const source = cities.find((c) => c.id === cityId);
    const date = departure;
    if (cat === 'OFFICE_COMMUTE' && !days.length) return Alert.alert('Choose at least one weekday');
    if (!source || !vehicleId) return Alert.alert('Select a city and verified vehicle');
    if (date.getTime() <= Date.now() || date.getTime() > Date.now() + 90 * 86400000)
      return Alert.alert('Choose a future departure within 90 days.');
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0)
      return Alert.alert('Enter a valid price per seat');
    setBusy(true);
    try {
      if (!complete || !origin || !target || !(await allowLocation())) return;
      const published = await api<{ listingIds: string[] }>('/listings', {
        method: 'POST',
        body: {
          locationAllowed: true,
          weekdays: cat === 'OFFICE_COMMUTE' ? days : undefined,
          category: cat,
          cityId,
          vehicleId,
          origin,
          stops: stops.filter(Boolean),
          dest: target,
          departsAt: date.toISOString(),
          allowsFullVehicle: cat === 'TAXI' && exclusive,
          totalSeats: seats,
          pricePerSeat: inr(Number(amount)),
        },
      });
      depart(nextHour());
      via([]);
      drop(null);
      setAmount('');
      setSeats(1);
      setExclusive(false);
      open('Published');
      Alert.alert(
        cat === 'OFFICE_COMMUTE'
          ? published.listingIds.length + ' commute trips published'
          : 'Ride published',
        origin.name +
          ' → ' +
          target.name +
          (cat === 'OFFICE_COMMUTE'
            ? ' · Selected weekdays for two weeks'
            : ' · ' + formatDeparture(date.toISOString())),
      );
    } catch (e) {
      Alert.alert(
        'Publication unconfirmed',
        e instanceof ApiError ? e.message : 'Check your listings before retrying.',
      );
    } finally {
      setBusy(false);
    }
  }

  const preview = useMemo(() => {
    const rupees = Number(amount);
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(amount) || rupees <= 0) return null;
    return previewPlatformFee({
      category: cat,
      rule: { kind: 'PERCENT', basisPoints: 500 },
      amount: inr(rupees) * seats,
      seats,
    });
  }, [amount, cat, seats]);

  const feeLabel = 'Platform fee (5%)';
  const gross = preview ? inr(Number(amount)) * seats : 0;

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{
        paddingTop: insets.top + 12,
        paddingHorizontal: 16,
        paddingBottom: 40,
        gap: 16,
      }}
    >
      <Text style={{ color: t.text, fontSize: 24, fontWeight: '800' }}>Publish a ride</Text>

      {API_CONFIGURED && !guest && (
        <Pressable
          onPress={() => open('Published')}
          style={{ padding: 14, backgroundColor: t.surface, borderRadius: 14 }}
        >
          <Text style={{ color: t.primary, fontWeight: '700' }}>Manage my published rides →</Text>
        </Pressable>
      )}
      <Text style={{ color: t.text, fontWeight: '700', fontSize: 18 }}>1. Choose your route</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {publishable.map((c) => (
          <Pressable
            key={c}
            onPress={() => {
              if (cat === c) return;
              setCat(c);
              via([]);
              setExclusive(false);
              city('');
              pick(null);
              vehicle('');
              cap(1);
              setSeats(1);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: cat === c }}
            style={{
              paddingHorizontal: 14,
              height: 44,
              justifyContent: 'center',
              borderRadius: 999,
              backgroundColor: cat === c ? palette.deepIndigo : t.surface,
              borderWidth: 1,
              borderColor: cat === c ? t.primary : t.border,
            }}
          >
            <Text style={{ color: cat === c ? '#fff' : t.text, fontWeight: '600' }}>
              {c === 'CAR_POOL' ? 'Personal Car' : c === 'OFFICE_COMMUTE' ? 'Office commute' : 'Taxi'}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text style={{ color: t.sub }}>
        {cat === 'CAR_POOL'
          ? 'Lawful private cost-sharing only — not a commercial taxi service.'
          : cat === 'TAXI'
            ? 'Only verified commercial drivers with valid permits can publish taxi services.'
            : cat === 'BIKE_POOL'
              ? 'Available only in cities where bike pooling is legally permitted.'
              : 'Publish the selected weekdays for two weeks starting from the chosen date.'}
      </Text>

      {API_CONFIGURED && (
        <>
          <Text style={{ color: t.text }}>Departure service area</Text>
          {!options && <Button title="Reload options" onPress={load} />}
          {options && !cities.length && (
            <Text style={{ color: t.sub }}>No enabled cities for this category.</Text>
          )}
          {cities.map((c) => (
            <Button
              key={c.id}
              title={(cityId === c.id ? '✓ ' : '') + c.name + ', ' + c.state}
              onPress={() => {
                city(c.id);
                if (!origin || CITIES.some((p) => p.name === origin.name))
                  pick(CITIES.find((p) => p.name === c.name) ?? null);
              }}
            />
          ))}
          <PlaceField
            label="Pickup"
            value={origin}
            onChange={(p) => {
              pick(p);
              const area = p?.name.split(',').pop()?.trim();
              const match = cities.find((c) => c.name === area);
              if (match) city(match.id);
              if (p && CITIES.some((c) => c.name === p.name && c.lat === p.lat && c.lng === p.lng)) {
                const service = cities.find((c) => c.name === p.name);
                city(service?.id ?? '');
                if (!service) Alert.alert('Choose an enabled departure city');
              }
            }}
          />
          {stops.map((p, i) => (
            <View key={i} style={{ gap: 6 }}>
              <PlaceField
                label={'Stop ' + (i + 1)}
                value={p}
                onChange={(next) => via((old) => old.map((s, j) => (j === i ? next : s)))}
              />
              <Button title="Remove stop" onPress={() => via((old) => old.filter((_, j) => i !== j))} />
            </View>
          ))}
          {cat !== 'OFFICE_COMMUTE' && stops.length < 5 && (
            <Button title="+ Add pickup or drop-off stop" onPress={() => via((old) => [...old, null])} />
          )}
          {!!stops.length && (
            <Text style={{ color: t.sub }}>
              Add stops in travel order. The listed seat fare applies to each booking, including shorter
              journeys.
            </Text>
          )}
          <PlaceField label="Destination" value={target} onChange={drop} />
          <Text style={{ color: t.text, fontWeight: '700', fontSize: 18 }}>2. Driver and vehicle</Text>
          {origin && target && !stops.includes(null) && (
            <RoutePreview points={[origin, ...stops.filter((s): s is Place => !!s), target]} />
          )}
          {guest ? (
            <Button title="Sign in to publish" onPress={() => promptLogin(true)} />
          ) : (
            <>
              <PersonalInfo ready={ready} />
              {trial && cat !== 'TAXI' ? (
                <Button
                  title={vehicleId ? '✓ Test sedan · 3 passenger seats' : 'Use sample car & documents'}
                  onPress={async () => {
                    try {
                      const r = await api<{ id: string }>('/dispatch/carpool', { method: 'POST' });
                      vehicle(r.id);
                      cap(3);
                    } catch (e) {
                      Alert.alert('Test vehicle unavailable', (e as Error).message);
                    }
                  }}
                />
              ) : (
                <Vehicles
                  cat={cat}
                  key={cat}
                  selected={vehicleId}
                  select={(id, max) => {
                    vehicle(id);
                    cap(max);
                    setSeats((n) => Math.min(n, max));
                  }}
                />
              )}
            </>
          )}
          <Text style={{ color: t.sub }}>
            Allow location while using MoveOn to publish. GPS only sets your pickup when you choose it.
          </Text>
        </>
      )}
      <Text style={{ color: t.text, fontWeight: '700', fontSize: 18 }}>3. Departure and fare</Text>
      {cat === 'OFFICE_COMMUTE' && <Weekdays days={days} set={week} />}
      <DeparturePicker value={departure} onChange={depart} />
      <Text style={{ color: t.text }}>Price per seat (₹)</Text>
      <TextInput
        value={amount}
        onChangeText={setAmount}
        keyboardType="numeric"
        placeholder="Amount (₹)"
        placeholderTextColor={t.sub}
        accessibilityLabel="Contribution amount in rupees"
        style={{
          borderWidth: 1,
          borderColor: t.border,
          color: t.text,
          borderRadius: 14,
          height: 52,
          paddingHorizontal: 14,
          fontSize: 18,
        }}
      />

      {cat !== 'BIKE_POOL' && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Text style={{ color: t.text }}>
            {vehicleId ? 'Seats · max ' + capacity : 'Select vehicle for seats'}
          </Text>
          <Pressable
            onPress={() => setSeats(Math.max(1, seats - 1))}
            style={{ padding: 12 }}
            accessibilityLabel="Fewer seats"
          >
            <Text style={{ color: t.text, fontSize: 20 }}>−</Text>
          </Pressable>
          <Text style={{ color: t.text, fontWeight: '700' }}>{seats}</Text>
          <Pressable
            onPress={() => setSeats(Math.min(capacity, seats + 1))}
            style={{ padding: 12 }}
            accessibilityLabel="More seats"
          >
            <Text style={{ color: t.text, fontSize: 20 }}>+</Text>
          </Pressable>
        </View>
      )}

      {cat === 'TAXI' && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: exclusive }}
          onPress={() => setExclusive(!exclusive)}
          style={{ padding: 14, backgroundColor: t.surface, borderRadius: 12 }}
        >
          <Text style={{ color: t.text }}>
            {exclusive ? '☑' : '☐'} Allow whole-taxi booking at the combined seat price
          </Text>
        </Pressable>
      )}
      {preview && (
        <FeeBreakdown
          title="Estimated earnings if all seats sell"
          rows={[
            { label: 'Listed amount', amountPaise: gross },
            { label: feeLabel, amountPaise: preview.platformFee, negative: true },
            { label: 'You receive', amountPaise: preview.publisherReceives, bold: true },
          ]}
        />
      )}
      <Text style={{ color: t.sub, fontSize: 12 }}>
        Fees apply only to successfully completed bookings. Before any separately applicable adjustments.
      </Text>

      {API_CONFIGURED && (
        <View style={{ backgroundColor: t.surface, padding: 16, borderRadius: 16, gap: 6 }}>
          <Text style={{ fontSize: 16, color: t.text, fontWeight: '700' }}>Before publishing</Text>
          <Text style={{ color: t.sub }}>
            {cityId && origin && target ? '✓' : '○'} Service area, pickup and destination
          </Text>
          <Text style={{ color: t.sub }}>{complete ? '✓' : '○'} Personal information</Text>
          <Text style={{ color: t.sub }}>
            {vehicleId ? '✓' : '○'} {trial && cat !== 'TAXI' ? 'Test sedan' : 'Verified vehicle with photo'}
          </Text>
          <Text style={{ color: t.sub }}>
            {preview && departure.getTime() > Date.now() ? '✓' : '○'} Future departure and fare
          </Text>
        </View>
      )}
      <Pressable
        disabled={!API_CONFIGURED || busy}
        onPress={() => {
          if (guest) return promptLogin(true);
          if (!complete) return Alert.alert('Save your personal information first');
          if (!vehicleId) return Alert.alert('Choose your vehicle first');
          if (stops.includes(null)) return Alert.alert('Complete or remove empty stops');
          if (!cityId || !origin || !target || (origin.lat === target.lat && origin.lng === target.lng))
            return Alert.alert('Select a service area and two different stops');
          const itinerary = [origin, ...stops.filter((s): s is Place => !!s), target];
          if (new Set(itinerary.map((p) => p.lat + ',' + p.lng)).size !== itinerary.length)
            return Alert.alert('Each stop must be different. Check your route before publishing.');
          if (departure.getTime() <= Date.now() || departure.getTime() > Date.now() + 90 * 86400000)
            return Alert.alert('Choose a future departure within 90 days.');
          if (!preview) return Alert.alert('Enter a valid fare with up to two decimal places.');
          Alert.alert(
            cat === 'OFFICE_COMMUTE' ? 'Publish ' + days.length * 2 + ' office trips?' : 'Publish journey?',
            itinerary.map((p) => p.name).join(' → ') +
              '\n' +
              formatDeparture(departure.toISOString()) +
              ' IST\n' +
              seats +
              ' seat(s) · ₹' +
              amount +
              ' each' +
              (cat === 'OFFICE_COMMUTE' ? ' per trip. Selected weekdays for 14 days from this date.' : ''),
            [{ text: 'Cancel' }, { text: 'Publish', onPress: publish }],
          );
        }}
        accessibilityRole="button"
        style={{
          backgroundColor: palette.deepIndigo,
          height: 52,
          borderRadius: 16,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>
          {!API_CONFIGURED ? 'Demo · preview only' : busy ? 'Publishing…' : 'Review and publish'}
        </Text>
      </Pressable>
    </ScrollView>
  );
}
