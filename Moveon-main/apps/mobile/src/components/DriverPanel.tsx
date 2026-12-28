import {Button} from '../components/Controls';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { TripPayment } from './TripPayment';
import React, { useCallback, useRef, useState } from 'react';
import { Alert, AppState,  Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as Location from 'expo-location';
import { api } from '../api/client';
import { useTheme } from '../theme';
import { TripTools } from './TripTools';
import { formatDeparture } from '../format';

type Passenger = { pickup:string;drop:string; id: string; name: string; seats: number; boarded: boolean };
type Ride = { id: string; origin: string; destination: string; departsAt: string; passengers: Passenger[] };
const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body });
const message = (e: unknown) => (e instanceof Error ? e.message : 'Please retry');

function Rider({ person, reload }: { person: Passenger; reload: () => void }) {
  const t = useTheme();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const nav=useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [tools, show] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      {
        const r = await post<{ verified: boolean; attemptsLeft: number }>(
          '/trips/' + person.id + '/verify-otp',
          { code },
        );
        setCode('');
        if (!r.verified) return Alert.alert('Incorrect code', r.attemptsLeft + ' attempts remaining');
      }
      reload();
    } catch (e) {
      Alert.alert('Could not update booking', message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 8, paddingTop: 10, borderTopWidth: 1, borderColor: t.border }}>
      <Text style={{ color: t.text }}>
        {person.name} · {person.seats} seat(s) · {person.id.slice(-6)}
      </Text>
      <TripPayment driver id={person.id} boarded={person.boarded} reload={reload}/>
      {!person.boarded && (
        <>
          <TextInput
            keyboardType="number-pad"
            maxLength={4}
            value={code}
            onChangeText={setCode}
            placeholder="Pickup code"
            placeholderTextColor={t.sub}
            style={{ color: t.text, padding: 12, backgroundColor: t.bg, borderRadius: 10 }}
          />
          <Button title="Verify PIN and start ride" disabled={busy || !/^\d{4}$/.test(code)} onPress={submit} />
        </>
      )}
      <Text style={{color:t.text}}>{person.pickup} → {person.drop}</Text>
      <Button title="Message passenger" onPress={()=>nav.navigate('Chat',{bookingId:person.id})}/>
      <Button title={tools ? 'Hide trip tools' : 'Trip tools'} onPress={() => show(!tools)} />
      {tools && <TripTools driver id={person.id} boarded={person.boarded} />}
    </View>
  );
}

export function DriverPanel() {
  const t = useTheme();
  const [rides, setRides] = useState<Ride[]>([]);
  const [status, setStatus] = useState('');
  const [sharing, setSharing] = useState('');
  const session = useRef<{ id: string; watch?: Location.LocationSubscription; started?: boolean }>();
  const stop = useCallback(() => {
    const active = session.current;
    if (!active) return;
    session.current = undefined;
    active.watch?.remove();
    setSharing('');
    setStatus('Location sharing stopped on this device.');
    if (active.started)
      void post('/tracking/listings/' + active.id + '/end').catch(() =>
        setStatus('Device stopped. Server may still show the last position.'),
      );
  }, []);
  const refresh = useCallback(async () => {
    try {
      const list = await api<Ride[]>('/tracking/mine');
      setRides(list);
      if (session.current && !list.some((r) => r.id === session.current?.id && r.passengers.length)) stop();
    } catch (e) {
      setStatus(message(e));
    }
  }, [stop]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const timer = setInterval(()=>{if(AppState.currentState==='active') void refresh();},15000);
      const listener = AppState.addEventListener('change', (s) => {
        if (s === 'background') stop();
      });
      return () => {
        clearInterval(timer);
        listener.remove();
        stop();
      };
    }, [refresh, stop]),
  );

  async function start(id: string) {
    if (session.current) return;
    const active: { id: string; watch?: Location.LocationSubscription; started?: boolean } = { id };
    session.current = active;
    setSharing(id);
    setStatus('Requesting location access…');
    const base = '/tracking/listings/' + id;
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (session.current !== active) return;
      if (!permission.granted) throw new Error('Location permission required to share your position.');
      await post(base + '/start');
      if (session.current !== active) {
        await post(base + '/end');
        return;
      }
      active.started = true;
      setStatus('Waiting for a location fix…');
      let last = 0;
      const watch = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 6000, distanceInterval: 10 },
        async (fix) => {
          if (session.current !== active || Date.now() - last < 5000) return;
          last = Date.now();
          try {
            const r = await post<{ accepted: boolean }>(base + '/ping', {
              lat: fix.coords.latitude,
              lng: fix.coords.longitude,
              accuracyM: fix.coords.accuracy,
              recordedAt: new Date(fix.timestamp).toISOString(),
            });
            if (session.current === active && r.accepted)
              setStatus('Last shared at ' + new Date().toLocaleTimeString());
          } catch (e) {
            if (session.current === active) setStatus('Position update failed. ' + message(e));
          }
        },
      );
      if (session.current === active) active.watch = watch;
      else watch.remove();
    } catch (e) {
      if (session.current === active) {
        stop();
        setStatus(message(e));
      }
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>My published rides</Text>
      <Button title="Refresh rides" onPress={refresh} />
      <Text style={{ color: t.sub }}>
        {status ||
          (rides.length
            ? 'Sharing stops when you leave this screen or background the app.'
            : 'No rides loaded.')}
      </Text>
      {rides.map((r) => (
        <View key={r.id} style={{ padding: 14, borderRadius: 14, backgroundColor: t.surface, gap: 10 }}>
          <Text style={{ color: t.text, fontWeight: '700' }}>
            {r.origin} → {r.destination}
          </Text>
          <Text style={{ color: t.sub }}>
            {formatDeparture(r.departsAt)} · {r.passengers.length} confirmed bookings
          </Text>
          {sharing === r.id ? (
            <Button title="Stop sharing" onPress={stop} />
          ) : (
            <Button
              disabled={!!sharing || !r.passengers.length}
              title="Share location with passengers"
              onPress={() => start(r.id)}
            />
          )}
          {r.passengers.map((p) => (
            <Rider key={p.id} person={p} reload={refresh} />
          ))}
        </View>
      ))}
    </View>
  );
}
