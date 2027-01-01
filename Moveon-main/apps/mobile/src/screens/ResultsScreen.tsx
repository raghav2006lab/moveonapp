import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, View, ActivityIndicator } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme, palette, categoryMeta } from '../theme';
import { API_CONFIGURED } from '../config';
import { Alert } from 'react-native';
import { Action } from '../components/RouteActions';
import { useAuth } from '../auth/AuthContext';
import { api, ApiError } from '../api/client';
import { Ride, SortKey, searchRides } from '../api/listings';
import { RideCard } from '../components/RideCard';
import { dateIST } from '../format';
import type { RootStackParamList } from '../navigation/types';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'best', label: 'Best match' },
  { key: 'price', label: 'Lowest price' },
  { key: 'earliest', label: 'Earliest' },
  { key: 'rating', label: 'Top rated' },
  { key: 'detour', label: 'Shortest detour' },
];
type DayKey = 'chosen' | 'any' | 'today' | 'tomorrow';
const DAYS: { key: DayKey; label: string }[] = [
  { key: 'any', label: 'Any day' },
  { key: 'today', label: 'Today' },
  { key: 'tomorrow', label: 'Tomorrow' },
];
const CITY_RADIUS_KM = 25; // search is by city centre until a maps service gives exact places

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={{
        minHeight: 44,
        paddingHorizontal: 14,
        justifyContent: 'center',
        borderRadius: 999,
        marginRight: 8,
        borderWidth: 1,
        borderColor: on ? palette.deepIndigo : t.border,
        backgroundColor: on ? palette.deepIndigo : t.surface,
      }}
    >
      <Text style={{ color: on ? '#fff' : t.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function ResultsScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Results'>) {
  const t = useTheme();
  const { status } = useAuth();
  const { from, to, passengers, category } = route.params;
  const [sort, setSort] = useState<SortKey>(route.params.sort ?? 'best');
  const [day, setDay] = useState<DayKey>(
    route.params.date
      ? 'chosen'
      : route.params.day === 'Today'
        ? 'today'
        : route.params.day === 'Tomorrow'
          ? 'tomorrow'
          : 'any',
  );
  const [ac, A] = useState(false),
    [kind, K] = useState(''),
    [price, P] = useState(0),
    [part, slot] = useState(-1);
  const date =
    day === 'chosen' ? route.params.date : day === 'any' ? undefined : dateIST(day === 'today' ? 0 : 1);
  const [verifiedOnly, setVerifiedOnly] = useState(route.params.verifiedOnly ?? false);
  const [rides, setRides] = useState<Ride[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    navigation.setOptions({ title: `${from.name} \u2192 ${to.name}` });
  }, [navigation, from.name, to.name]);

  const load = useCallback(async () => {
    if (!API_CONFIGURED) return;
    const id = ++latest.current; // an older, slower answer must never replace a newer one
    setLoading(true);
    setError(null);
    setRides(null);
    try {
      const r = await searchRides({
        from,
        to,
        seats: passengers,
        category,
        sort,
        verifiedOnly,
        radiusKm: CITY_RADIUS_KM,
        date,
        ac,
        kind,
        maxPrice: price,
        weekdays: route.params.weekdays,
        startMinute: part < 0 ? route.params.startMinute : part * 360,
        endMinute: part < 0 ? route.params.endMinute : (part + 1) * 360,
      });
      if (id === latest.current) setRides(r);
    } catch (e) {
      if (id === latest.current)
        setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [
    from,
    to,
    passengers,
    category,
    sort,
    day,
    verifiedOnly,
    date,
    ac,
    kind,
    price,
    part,
    route.params,
    status,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!API_CONFIGURED)
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, padding: 24, gap: 8 }}>
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>Search needs a server</Text>
        <Text style={{ color: t.sub }}>
          This app is in demo mode, so there are no real rides to search. Set the server address in
          apps/mobile/.env (see .env.example) and restart the app.
        </Text>
      </View>
    );

  const header = (
    <View style={{ gap: 10, paddingBottom: 8 }}>
      <Text style={{ color: t.sub }}>
        {passengers} seat{passengers > 1 ? 's' : ''}
        {category ? ` · ${categoryMeta[category].label}` : ' · All types'} · within {CITY_RADIUS_KM} km of
        each selected stop
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {route.params.date && (
          <Chip label={route.params.date} on={day === 'chosen'} onPress={() => setDay('chosen')} />
        )}
        {DAYS.map((d) => (
          <Chip key={d.key} label={d.label} on={day === d.key} onPress={() => setDay(d.key)} />
        ))}
        <Chip label="Verified only" on={verifiedOnly} onPress={() => setVerifiedOnly(!verifiedOnly)} />
      </ScrollView>
      {route.params.returnDate && (
        <Chip
          label={'Search return · ' + route.params.returnDate}
          on={false}
          onPress={() =>
            navigation.push('Results', {
              ...route.params,
              from: to,
              to: from,
              date: route.params.returnDate,
              returnDate: undefined,
            })
          }
        />
      )}
      {category === 'BUS' && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Chip label="AC" on={ac} onPress={() => A(!ac)} />
          {['SEAT', 'SLEEPER', 'SEMI_SLEEPER'].map((v, i) => (
            <Chip
              key={v}
              label={['Seater', 'Sleeper', 'Semi-sleeper'][i]}
              on={kind === v}
              onPress={() => K(kind === v ? '' : v)}
            />
          ))}
        </ScrollView>
      )}
      {category !== 'OFFICE_COMMUTE' && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {['Before 6 am', '6 am – noon', 'Noon – 6 pm', 'After 6 pm'].map((v, i) => (
            <Chip key={v} label={v} on={part === i} onPress={() => slot(part === i ? -1 : i)} />
          ))}
          {[300, 500, 1000, 1500].map((v) => (
            <Chip
              key={v}
              label={'Up to ₹' + v}
              on={price === v * 100}
              onPress={() => P(price === v * 100 ? 0 : v * 100)}
            />
          ))}
        </ScrollView>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {SORTS.map((s) => (
          <Chip key={s.key} label={s.label} on={sort === s.key} onPress={() => setSort(s.key)} />
        ))}
      </ScrollView>
    </View>
  );

  return (
    <FlatList
      ListFooterComponent={
        status === 'signedIn' &&
        !loading &&
        !error &&
        !verifiedOnly &&
        !ac &&
        !kind &&
        !price &&
        part < 0 &&
        !route.params.weekdays ? (
          <Action
            label="Watch this route for 7 days"
            run={async () => {
              await api('/ride-requests', {
                method: 'POST',
                body: { from, to, seats: passengers, category, date },
              });
              Alert.alert(
                'Search saved',
                'Check Home → Ride updates for available seats within 25 km. No seat is reserved.',
              );
            }}
          />
        ) : null
      }
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
      data={rides ?? []}
      keyExtractor={(r) => [r.listingId, r.boarding, r.alighting].join('-')}
      renderItem={({ item }) => (
        <View style={{ gap: 6 }}>
          {item.category === 'BUS' && item.ac && (
            <Text style={{ color: t.primary, fontWeight: '700' }}>AC bus</Text>
          )}
          {!!item.departures?.length && (
            <Text style={{ color: t.primary, fontWeight: '700' }}>Office pool · Choose multiple dates</Text>
          )}
          <RideCard
            ride={item}
            onPress={
              item.isDemo
                ? undefined
                : () => navigation.navigate('RideDetail', { ride: item, seats: passengers })
            }
          />
        </View>
      )}
      ListHeaderComponent={header}
      refreshing={loading && rides !== null}
      onRefresh={() => {
        void load();
      }}
      ListEmptyComponent={
        loading ? (
          <ActivityIndicator style={{ marginTop: 32 }} color={palette.deepIndigo} />
        ) : error ? (
          <View style={{ gap: 12, alignItems: 'flex-start', marginTop: 16 }}>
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
        ) : rides ? (
          <View style={{ gap: 6, marginTop: 16 }}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>No rides match yet</Text>
            <Text style={{ color: t.sub }}>
              Try another day, turn off Verified only, or search another route. New rides are added all the
              time.
            </Text>
          </View>
        ) : null
      }
    />
  );
}
