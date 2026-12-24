import React, { useState, useCallback } from 'react';
import { View, Text, TextInput, Share, Pressable } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { Preview, CategoryKey, categoryMeta, useTheme } from '../theme';
import { Place } from '../places';
import { alertsOn, enableAlerts, disableAlerts } from '../alerts';
import { api } from '../api/client';
import { Action } from './RouteActions';

type Trip = { id: string; origin_name: string; dest_name: string; driving: boolean; passenger: string };
type Info = {
  enabled: boolean;
  invite_code: string;
  joined: boolean;
  earned: number;
  pending: Trip[];
  received: { rating: number; comment: string | null }[];
  routes: { id: string; origin: Place; destination: Place; seats: number; category: CategoryKey }[];
};
function Review({ trip, refresh }: { trip: Trip; refresh: () => void }) {
  const t = useTheme();
  const [rating, rate] = useState(0);
  const [comment, write] = useState('');
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: t.text, fontWeight: '700' }}>
        Rate {trip.driving ? trip.passenger : 'your driver or operator'} · {trip.origin_name} →{' '}
        {trip.dest_name}
      </Text>
      <View style={{ flexDirection: 'row' }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            onPress={() => rate(n)}
            accessibilityRole="button"
            accessibilityLabel={n + ' stars'}
            accessibilityState={{ selected: rating === n }}
            style={{ minWidth: 44, minHeight: 44 }}
          >
            <Text style={{ color: n <= rating ? '#d58b04' : t.sub, fontSize: 32 }}>
              {n <= rating ? '★' : '☆'}
            </Text>
          </Pressable>
        ))}
      </View>
      {rating > 0 && (
        <>
          <TextInput
            placeholder="Optional review · avoid personal details"
            placeholderTextColor={t.sub}
            style={{ color: t.text, padding: 10, borderWidth: 1, borderRadius: 10, borderColor: t.border }}
            value={comment}
            onChangeText={write}
            multiline
            maxLength={400}
          />
          <Action
            label="Submit review"
            run={async () => {
              await api('/community/review', { method: 'POST', body: { id: trip.id, rating, comment } });
              refresh();
            }}
          />
        </>
      )}
    </View>
  );
}
export function Community() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const t = useTheme();
  const [info, set] = useState<Info>();
  const [error, fail] = useState(false);
  const [code, edit] = useState('');
  const [on, toggle] = useState(false);
  const [version, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      api<Info>('/community')
        .then((data) => {
          if (active) {
            set(data);
            fail(false);
          }
        })
        .catch(() => {
          if (active) fail(true);
        });
      alertsOn()
        .then((v) => {
          if (active) toggle(v);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }, [version]),
  );
  const preview=React.useContext(Preview);
  const title = { color: t.text, fontWeight: '700' as const, fontSize: 18 };
  const note = { color: t.sub, lineHeight: 20 };
  const card = {
    backgroundColor: t.surface,
    borderWidth: 1,
    borderColor: t.border,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  };
  return (
    <>
      <View style={card}>
        <Text style={title}>Ride alerts</Text>
        {preview?<Text style={note}>Check Bookings for updates. Push alerts are off in this preview.</Text>:<>
        <Text style={note}>Booking updates and a reminder 30 minutes before departure.</Text>
        <Action
          label={on ? 'Turn off notifications' : 'Enable notifications'}
          run={async () => {
            await (on ? disableAlerts() : enableAlerts());
            toggle(!on);
          }}
        />
        </>}
      </View>
      {error && <Action label="Couldn’t load your trips · Retry" run={refresh} />}
      {info && (
        <>
          <View style={card}>
            <Text style={title}>Favourite routes</Text>
            {!info.routes.length && <Text style={note}>Tap ♡ Save route on a ride to find it here.</Text>}
            {info.routes.map((r) => (
              <View key={r.id} style={{ gap: 6 }}>
                <Text style={{ color: t.text, fontWeight: '700' }}>
                  {r.origin.name} → {r.destination.name}
                </Text>
                <Text style={note}>
                  {categoryMeta[r.category].label} · {r.seats} seat(s)
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Action
                    label="Find rides"
                    run={() =>
                      nav.navigate('Results', {
                        from: r.origin,
                        to: r.destination,
                        passengers: r.seats,
                        category: r.category,
                      })
                    }
                  />
                  <Action
                    label="Remove"
                    run={async () => {
                      await api('/community/route', { method: 'POST', body: { id: r.id, remove: true } });
                      refresh();
                    }}
                  />
                </View>
              </View>
            ))}
          </View>
          {info.enabled && (
            <View style={card}>
              <Text style={title}>Refer & earn · ₹{info.earned * 20} earned</Text>
              <Text style={note}>
                Earn ₹20 in ride credit when a friend enters your code before booking and completes their
                first verified trip paying at least ₹200 with another provider.
              </Text>
              <Text selectable style={title}>
                {info.invite_code}
              </Text>
              <Action
                label="Invite a friend"
                run={() =>
                  Share.share({
                    message:
                      'Join MoveOn and enter ' +
                      info.invite_code +
                      ' in Profile before booking. I can earn ₹20 ride credit after your first qualifying ride.',
                  })
                }
              />
              {!info.joined && (
                <>
                  <TextInput
                    placeholder="Friend’s code"
                    placeholderTextColor={t.sub}
                    value={code}
                    autoCapitalize="characters"
                    maxLength={12}
                    onChangeText={edit}
                    style={{
                      color: t.text,
                      padding: 10,
                      borderWidth: 1,
                      borderColor: t.border,
                      borderRadius: 10,
                    }}
                  />
                  <Action
                    label="Apply code"
                    run={async () => {
                      await api('/community/invite', { method: 'POST', body: { code } });
                      refresh();
                    }}
                  />
                </>
              )}
            </View>
          )}
          <View style={card}>
            <Text style={title}>Trip reviews</Text>
            {info.pending.map((p) => (
              <Review key={p.id} trip={p} refresh={refresh} />
            ))}
            <Text style={note}>
              {info.received.length
                ? 'Recent feedback for you'
                : 'Feedback will appear after completed trips.'}
            </Text>
            {info.received.map((r, i) => (
              <Text key={i} style={{ color: t.text }}>
                {'★'.repeat(r.rating)} {r.comment}
              </Text>
            ))}
          </View>
        </>
      )}
    </>
  );
}
