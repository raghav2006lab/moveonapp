import React from 'react';
import { Alert, Linking, Pressable, Share, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useTheme } from '../theme';
import { api } from '../api/client';
import { formatDeparture } from '../format';
import type { Ride } from '../api/listings';
import type { BookingDetail } from '../api/bookings';

export function Action({ label, run }: { label: string; run: () => unknown }) {
  const t = useTheme();
  const [busy, setBusy] = React.useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={async () => {
        setBusy(true);
        try {
          await run();
        } catch (e) {
          Alert.alert('MoveOn', e instanceof Error ? e.message : 'Please try again.');
        } finally {
          setBusy(false);
        }
      }}
      style={{
        borderWidth: 1,
        borderColor: t.border,
        paddingHorizontal: 13,
        borderRadius: 14,
        minHeight: 44,
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontWeight: '700', color: t.text }}>{busy ? 'Please wait…' : label}</Text>
    </Pressable>
  );
}
export function RouteActions({ ride, seats }: { ride: Ride | BookingDetail; seats: number }) {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const message =
    'MoveOn • ' +
    ride.origin +
    ' → ' +
    ride.destination +
    ' • ' +
    formatDeparture(ride.departsAt) +
    ' IST. Search this route in MoveOn.';
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {'from' in ride && ride.from && (
        <Action
          label="Book again"
          run={() =>
            nav.navigate('Results', {
              from: ride.from,
              to: ride.to,
              passengers: seats,
              category: ride.category,
            })
          }
        />
      )}
      {!('isDemo' in ride && ride.isDemo) && (
        <Action
          label="♡ Save route"
          run={async () => {
            await api('/community/route', {
              method: 'POST',
              body: { id: ride.listingId, seats: Math.max(1, seats) },
            });
            Alert.alert('Route saved', 'Open Profile → Saved routes, reviews & alerts.');
          }}
        />
      )}
      <Action
        label="Share via WhatsApp"
        run={async () => {
          const text = ('isDemo' in ride && ride.isDemo ? 'Sample ride • ' : '') + message;
          try {
            await Linking.openURL('whatsapp://send?text=' + encodeURIComponent(text));
          } catch {
            await Share.share({ message: text });
          }
        }}
      />
    </View>
  );
}
