import {Button} from '../components/Controls';
import React, { useCallback, useState } from 'react';
import { View, Text, Pressable, ScrollView, FlatList, ActivityIndicator } from 'react-native';
import { useFocusEffect, useNavigation, CommonActions } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, categoryMeta, CategoryKey } from '../theme';
import { RideCard } from '../components/RideCard';
import { SearchCard } from '../components/SearchCard';
import { api } from '../api/client';
import type { Ride } from '../api/listings';
import { dateIST } from '../format';
import { API_CONFIGURED } from '../config';

export function ExploreScreen() {
  const t = useTheme(),
    insets = useSafeAreaInsets();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [category, choose] = useState<CategoryKey>();
  const [day, setDay] = useState('Any day'),
    [sort, order] = useState('earliest');
  const [verified, verify] = useState(false),
    [search, toggle] = useState(false);
  const [rides, set] = useState<Ride[]>([]),
    [error, fail] = useState(''),
    [loading, wait] = useState(true),
    [version, reload] = useState(0);
  const refresh = () => reload((v) => v + 1);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      if (!API_CONFIGURED) {
        fail('Connect to the MoveOn API to see available rides.');
        wait(false);
        return;
      }
      wait(true);
      fail('');
      set([]);
      const date = day === 'Any day' ? '' : '&date=' + dateIST(day === 'Today' ? 0 : 1);
      api<Ride[]>(
        '/explore?sort=' +
          sort +
          '&verifiedOnly=' +
          verified +
          date +
          (category ? '&category=' + category : ''),
      )
        .then((rows) => {
          if (live) set(rows);
        })
        .catch((e) => {
          if (live) fail(e.message);
        })
        .finally(() => {
          if (live) wait(false);
        });
      return () => {
        live = false;
      };
    }, [category, sort, verified, day, version]),
  );
  const chip = (label: string, on: boolean, press: () => void) => (
    <Pressable
      key={label}
      onPress={press}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={{
        backgroundColor: on ? t.primary : t.surface,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: on ? t.primary : t.border,
        paddingHorizontal: 14,
        minHeight: 44,
        justifyContent: 'center',
        marginRight: 8,
      }}
    >
      <Text style={{ color: on ? (t.dark?'#09203A':'white') : t.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
  return (
    <FlatList
      style={{ backgroundColor: t.bg }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, gap: 12, paddingBottom: 40 }}
      data={rides}
      keyExtractor={(r) => r.listingId}
      refreshing={loading}
      onRefresh={refresh}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ color: t.text, fontSize: 26, fontWeight: '800' }}>Explore</Text>
            <Button title={search ? 'Hide search' : 'Find a route'} onPress={() => toggle(!search)} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {chip('All rides', !category, () => choose(undefined))}
            {(Object.keys(categoryMeta) as CategoryKey[]).map((c) =>
              chip(categoryMeta[c].label, c === category, () => choose(c)),
            )}
          </ScrollView>
          {search && (
            <SearchCard
              onSearch={({ from, to, passengers }) =>
                nav.navigate('Results', {
                  from,
                  to,
                  passengers,
                  category,
                  day,
                  verifiedOnly: verified,
                  sort: sort as 'price' | 'rating' | 'earliest',
                })
              }
            />
          )}
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {['Any day', 'Today', 'Tomorrow'].map((d) => chip(d, day === d, () => setDay(d)))}
            {chip('Verified only', verified, () => verify(!verified))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {[
              ['earliest', 'Earliest'],
              ['price', 'Lowest price'],
              ['rating', 'Top rated'],
            ].map(([k, v]) => chip(v, sort === k, () => order(k)))}
          </ScrollView>
          <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>Available rides</Text>
          <Text style={{ color: t.sub }}>All routes · Your own rides appear in Bookings → Published.</Text>
        </View>
      }
      renderItem={({ item }) => (
        <RideCard
          ride={item}
          onPress={item.isDemo ? undefined : () => nav.navigate('RideDetail', { ride: item, seats: 1 })}
        />
      )}
      ListEmptyComponent={
        loading ? (
          <ActivityIndicator />
        ) : (
          <View style={{ backgroundColor: t.surface, borderRadius: 16, padding: 18, gap: 8 }}>
            <Text style={{ color: t.text }}>{error || 'No available rides match these filters.'}</Text>
            <Button title="Refresh" onPress={refresh} />
            {!error && (
              <Button title="Publish a ride" onPress={() => nav.dispatch(CommonActions.navigate('Publish'))} />
            )}
          </View>
        )
      }
    />
  );
}
