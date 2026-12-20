import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ExpoSpeechRecognitionModule as mic, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import * as Speech from 'expo-speech';
import type { RootStackParamList } from '../navigation/types';
import { useTheme, categoryMeta, palette, type CategoryKey } from '../theme';
import { CITIES } from '../places';
import { formatDeparture, dateIST, rupees } from '../format';
import { API_CONFIGURED } from '../config';
import { searchRides, type Ride } from '../api/listings';
import { RideCard } from '../components/RideCard';
import { demoRides } from '../data/demo';
import {
  fields,
  questions,
  interpret,
  missing,
  selection,
  slots,
  type Draft,
  type Trip,
} from '../assistant/trip';

const names = {
  to: 'Going to',
  from: 'Leaving from',
  category: 'Transport',
  date: 'Date',
  time: 'Time · IST',
  seats: 'Seats',
};
const prompts = {
  to: 'Aap kahan jaana chahte hain?',
  from: 'Kis shehar se chalna hai?',
  category: 'Kaise jaana hai?',
  date: 'Kis din jaana hai?',
  time: 'Kitne baje? Jaise subah 8 baje.',
  seats: 'Kitni seats chahiye?',
};
const example = 'Hisar se Chandigarh kal subah taxi, 2 seats';
const modes = Object.keys(categoryMeta) as CategoryKey[];
const describe = (q: Draft) => ({
  to: q.to?.name,
  from: q.from?.name,
  category: q.category && categoryMeta[q.category].label,
  date: q.date,
  time: q.time?.label,
  seats: q.seats?.toString(),
});

export function AssistantScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'Assistant'>) {
  const t = useTheme(),
    insets = useSafeAreaInsets();
  const [q, setQ] = useState<Draft>({});
  const [text, setText] = useState('');
  const [notice, setNotice] = useState('');
  const [last, setLast] = useState('');
  const [hindi, setHindi] = useState(false);
  const [listening, setListening] = useState(false);
  const [read, setRead] = useState(false);
  const [results, setResults] = useState<Ride[]>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const active = useRef(false),
    recording = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const field = missing(q);
  const labels = describe(q);
  const question = field
    ? (hindi ? prompts : questions)[field]
    : error
      ? 'Search failed. Check your connection and try again.'
      : !results
        ? 'Looking for rides…'
        : !results.length
          ? 'No matches. Tap a detail above to change your search.'
          : API_CONFIGURED
            ? 'Tap a ride or say “first ride” to review seats and payment.'
            : 'Practice results only. No seats can be booked in demo mode.';
  const locale = hindi ? 'hi-IN' : 'en-IN';
  const speak = useCallback(
    (line: string) => {
      void Speech.stop().then(() => {
        if (active.current && !recording.current) Speech.speak(line, { language: locale, rate: 0.95 });
      });
    },
    [locale],
  );
  function silence() {
    if (recording.current) {
      recording.current = false;
      mic.abort();
    }
    setListening(false);
    void Speech.stop();
  }
  useFocusEffect(
    useCallback(() => {
      active.current = true;
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'background') silence();
      });
      return () => {
        active.current = false;
        sub.remove();
        silence();
      };
    }, []),
  );
  useEffect(() => {
    if (read) speak(question);
  }, [read, question, speak]);
  useSpeechRecognitionEvent('result', (e) => {
    const transcript = e.results[0]?.transcript;
    if (recording.current && transcript) setText(transcript.slice(0, 240));
  });
  useSpeechRecognitionEvent('end', () => {
    recording.current = false;
    setListening(false);
  });
  useSpeechRecognitionEvent('error', (e) => {
    if (recording.current && e.error !== 'aborted')
      setNotice('Voice unavailable. Try typing or tap an answer.');
    recording.current = false;
    setListening(false);
  });
  async function listen() {
    if (recording.current) {
      mic.stop();
      return;
    }
    try {
      setNotice('');
      await Speech.stop();
      const permission = await mic.requestPermissionsAsync();
      if (!active.current || AppState.currentState === 'background') return;
      if (!permission.granted || !mic.isRecognitionAvailable()) {
        setNotice('Voice unavailable. You can type or tap an answer.');
        return;
      }
      recording.current = true;
      setListening(true);
      mic.start({ lang: locale, interimResults: true, continuous: false });
    } catch {
      recording.current = false;
      setListening(false);
      setNotice('Microphone unavailable. Please type your reply.');
    }
  }

  useEffect(() => {
    if (field) return;
    const trip = q as Trip;
    let current = true;
    const { from, to, date, category, seats, time } = trip;
    const matches = (ride: Ride) => {
      const instant = new Date(new Date(ride.departsAt).getTime() + 19800000);
      const minute = instant.getUTCHours() * 60 + instant.getUTCMinutes();
      return (
        Number.isFinite(+instant) &&
        instant.toISOString().slice(0, 10) === date &&
        minute >= time.start &&
        minute < time.end &&
        ride.category === category &&
        ride.availableSeats >= seats &&
        (!API_CONFIGURED || !ride.isDemo)
      );
    };
    async function load() {
      try {
        const rides: Ride[] = API_CONFIGURED
          ? await searchRides({
              from,
              to,
              date,
              category,
              seats,
              startMinute: time.start,
              endMinute: time.end,
              sort: 'earliest',
              radiusKm: 25,
              verifiedOnly: false,
            })
          : demoRides
              .filter((r) => r.from === from.name && r.to === to.name && date === dateIST(1))
              .map((r) => ({
                listingId: r.id,
                origin: r.from,
                destination: r.to,
                departsAt: date + 'T' + r.time + ':00+05:30',
                category: r.category,
                availableSeats: r.seats,
                pricePerSeat: r.price * 100,
                rating: r.rating,
                verified: r.verified,
                allowsFullVehicle: false,
                isDemo: true,
                pickupDistanceKm: 0,
                dropDistanceKm: 0,
              }));
        if (current) setResults(rides.filter(matches));
      } catch {
        if (current) setError(true);
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [q, field, attempt]);
  function clearResults() {
    setError(false);
    setResults(undefined);
    setText('');
    setNotice('');
    silence();
  }
  function send(value: string) {
    if (!value.trim()) return;
    const index = selection(value);
    if (results?.length && index !== undefined) {
      const ride = results[index];
      setText('');
      silence();
      if (!ride) {
        setNotice('Choose a number from the rides shown below.');
        return;
      }
      if (ride.isDemo) {
        setNotice('Practice only. No real seats are reserved.');
        return;
      }
      navigation.navigate('RideDetail', { ride, seats: q.seats! });
      return;
    }
    const next = interpret(q, value.trim());
    clearResults();
    setNotice(next.notice);
    setQ(next.q);
    setLast(value.trim());
    scroll.current?.scrollTo({ y: 0, animated: true });
  }
  function reset() {
    clearResults();
    setLast('');
    setQ({});
    scroll.current?.scrollTo({ y: 0 });
  }
  const options =
    field === 'category'
      ? modes.map((k) => categoryMeta[k].label)
      : field === 'date'
        ? ['Today', 'Tomorrow', ...Array.from({ length: 5 }, (_, i) => dateIST(i + 2))]
        : field === 'time'
          ? slots.map((s) => s.label)
          : field === 'seats'
            ? Array.from({ length: q.category === 'BIKE_POOL' ? 1 : 6 }, (_, i) => String(i + 1))
            : field === 'from' || field === 'to'
              ? CITIES.filter(
                  (c) =>
                    c.name !== q.from?.name &&
                    c.name !== q.to?.name &&
                    c.name.toLowerCase().includes(text.trim().toLowerCase()),
                ).map((c) => c.name)
              : [];
  const chip = (label: string, press: () => void, on = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      onPress={press}
      style={{
        paddingHorizontal: 13,
        minHeight: 44,
        justifyContent: 'center',
        backgroundColor: on ? palette.deepIndigo : t.surface,
        borderWidth: 1,
        borderColor: on ? palette.deepIndigo : t.border,
        borderRadius: 18,
      }}
    >
      <Text style={{ color: on ? 'white' : t.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: t.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={insets.top + 44}
    >
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 14 }}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {chip(hindi ? 'English' : 'हिन्दी', () => {
            silence();
            setHindi(!hindi);
          })}
          {chip(
            read ? 'Read aloud on' : 'Read aloud',
            () => {
              silence();
              setRead(!read);
            },
            read,
          )}
          {chip('Start over', reset)}
        </View>
        {!API_CONFIGURED && (
          <Text style={{ color: t.sub }}>
            Demo · Try Hisar to Chandigarh tomorrow morning by taxi. No real bookings.
          </Text>
        )}
        {!!last && (
          <Text
            style={{
              alignSelf: 'flex-end',
              maxWidth: '90%',
              color: t.text,
              backgroundColor: t.surface,
              padding: 12,
              borderRadius: 16,
            }}
          >
            {last}
          </Text>
        )}
        {fields.some((k) => q[k] !== undefined) && (
          <View style={{ backgroundColor: t.surface, borderRadius: 18, padding: 14, gap: 6 }}>
            <Text style={{ color: t.sub, fontSize: 13 }}>YOUR TRIP · TAP TO CHANGE</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {fields.map(
                (k) =>
                  labels[k] &&
                  chip(names[k] + ' · ' + labels[k], () => {
                    clearResults();
                    const draft = { ...q };
                    delete draft[k];
                    setQ(draft);
                  }),
              )}
            </View>
          </View>
        )}
        <View
          style={{
            backgroundColor: palette.deepIndigo,
            padding: 18,
            gap: 8,
            borderRadius: 20,
            borderBottomLeftRadius: 4,
          }}
        >
          <Text style={{ color: palette.freshMint, fontWeight: '700' }}>✦ MoveOn AI</Text>
          <Text accessibilityLiveRegion="polite" style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>
            {question}
          </Text>
          {field === 'to' && !last && (
            <Text style={{ color: '#f1efff' }}>Tell me the full trip or answer one question at a time.</Text>
          )}
        </View>
        {!!notice && (
          <Text accessibilityLiveRegion="polite" style={{ color: t.text }}>
            {notice}
          </Text>
        )}
        {field === 'to' && !q.from && chip('Try “' + example + '”', () => send(example))}
        {field === 'from' || field === 'to' ? (
          <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
            {options.map((o) => chip(o, () => send(o)))}
          </ScrollView>
        ) : (
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {options.map((o) => chip(o, () => send(o)))}
          </View>
        )}
        {field === 'date' && (
          <Text style={{ color: t.sub }}>Or type a date like 25 December. Times are in IST.</Text>
        )}
        {field === 'time' && (
          <Text style={{ color: t.sub }}>A specific time searches the next 60 minutes.</Text>
        )}
        {!field && !results && !error && <ActivityIndicator color={t.primary} />}
        {error &&
          chip('Try again', () => {
            clearResults();
            retry((v) => v + 1);
          })}
        {!field && results && API_CONFIGURED && (
          <Text style={{ color: t.sub }}>
            Within 25 km of each city centre. You confirm the booking and payment yourself.
          </Text>
        )}
        {results?.map((r, i) =>
          r.isDemo ? (
            <View
              key={r.listingId}
              style={{ padding: 16, backgroundColor: t.surface, borderRadius: 14, gap: 8 }}
            >
              <Text style={{ color: t.text, fontWeight: '700' }}>
                Demo · {r.origin} → {r.destination}
              </Text>
              <Text style={{ color: t.text }}>
                {formatDeparture(r.departsAt)} · {rupees(r.pricePerSeat * (q.seats ?? 1))} total
              </Text>
            </View>
          ) : (
            <View key={r.listingId} style={{ gap: 6 }}>
              <Text style={{ color: t.text, fontWeight: '700' }}>
                Option {i + 1} · {rupees(r.pricePerSeat * (q.seats ?? 1))} before cashback
              </Text>
              <RideCard
                ride={r}
                onPress={() => navigation.navigate('RideDetail', { ride: r, seats: q.seats! })}
              />
            </View>
          ),
        )}
      </ScrollView>
      <View
        style={{
          padding: 12,
          paddingBottom: Math.max(insets.bottom, 12),
          backgroundColor: t.surface,
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 12, color: t.sub }}>
          {listening
            ? 'Listening… Tap Stop, check the words, then send.'
            : 'Voice uses your phone’s speech service. Check the words before sending.'}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {chip(listening ? 'Stop' : 'Speak', () => void listen(), listening)}
          <TextInput
            accessibilityLabel="Trip details"
            value={text}
            onChangeText={setText}
            maxLength={240}
            placeholder="Type your reply"
            returnKeyType="send"
            placeholderTextColor={t.sub}
            editable={!listening}
            onSubmitEditing={() => send(text)}
            style={{
              flex: 1,
              padding: 12,
              borderWidth: 1,
              borderColor: t.border,
              borderRadius: 16,
              color: t.text,
            }}
          />
          <Pressable
            onPress={() => send(text)}
            disabled={listening || !text.trim()}
            accessibilityRole="button"
            style={{
              backgroundColor: palette.deepIndigo,
              padding: 14,
              borderRadius: 16,
              opacity: listening || !text.trim() ? 0.5 : 1,
            }}
          >
            <Text style={{ color: 'white', fontWeight: '700' }}>Send</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
