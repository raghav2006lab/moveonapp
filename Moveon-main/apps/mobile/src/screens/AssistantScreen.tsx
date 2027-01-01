import { guidance, predict } from '../assistant/intent';
import { queryFor, shortlist } from '../assistant/search';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState, Linking,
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
import {voiceDecision} from '../rideChoices';
import {readVoice} from '../voicePreference';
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
import { fields, questions, interpret, missing, selection, slots, type Draft, type Trip } from '../assistant/trip';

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
  category: q.category === 'ANY' ? 'Any transport' : q.category && categoryMeta[q.category].label,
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
  const [guide, setGuide] = useState<ReturnType<typeof guidance>>();
  const [last, setLast] = useState('');
  const [hindi, setHindi] = useState(false);
  const input=useRef<TextInput>(null);
  const [blocked,block]=useState(false);
  const [voiceError,voiceFail]=useState('');
  const [offline,setOffline]=useState(false);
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
  const question = guide
    ? guide[hindi ? 3 : 2]
    : field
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
    if (recording.current && e.error !== 'aborted') {
      voiceFail(e.error==='no-speech'||e.error==='speech-timeout'?'No words detected. Try again closer to the microphone.':
        e.error==='not-allowed'?'Enable microphone and speech permissions in Settings.':
        offline?'Offline recognition failed. Switch off Offline only or install the language pack.':
        'Speech service failed. Check the language and connection, or use your keyboard microphone.');
    }
    recording.current = false;
    setListening(false);
  });
  async function listen() {
    if (recording.current) {
      mic.stop();
      return;
    }
    try {
      voiceFail('');
      setNotice('');
      await Speech.stop();
      block(false);
      if(!await readVoice())return voiceFail('Turn on Voice / Microphone in Profile → Settings, or type your request.');
      if(Platform.OS==='web'){
        if(!navigator.mediaDevices?.getUserMedia)return voiceFail('Use a secure HTTPS page and a browser with microphone support.');
        try {
          const audio=await navigator.mediaDevices.getUserMedia({audio:true});
          audio.getTracks().forEach(track=>track.stop());
        } catch {return voiceFail('Check the microphone and allow access in browser site settings, or type your request.')}
      }
      const permission = Platform.OS==='web'?{granted:true}:await mic.requestPermissionsAsync();
      if (!active.current || AppState.currentState === 'background') return;
      const decision=voiceDecision(permission);
      if(decision==='settings'){block(true);return voiceFail('Microphone or speech access is blocked. Open Settings to allow it.')}
      if(decision==='retry')return voiceFail('Microphone permission denied. Tap the mic to try again or type your request.');
      if(!mic.isRecognitionAvailable())return voiceFail('Enable a speech recognition service or use your keyboard microphone.');
      if(offline&&!mic.supportsOnDeviceRecognition())return voiceFail('Switch off Offline only to use the phone speech service.');
      recording.current = true;
      setListening(true);
      mic.start({ requiresOnDeviceRecognition: offline, lang: locale, interimResults: true, continuous: false });
    } catch {
      recording.current = false;
      setListening(false);
      voiceFail('Microphone unavailable. Try the microphone on your keyboard.');
    }
  }

  useEffect(() => {
    if (field) return;
    const trip = q as Trip;
    let current = true;
    const { from, to, date, category, seats, time } = trip;
    async function load() {
      try {
        const rides: Ride[] = API_CONFIGURED
          ? await searchRides(queryFor(trip))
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
        if (current) setResults(shortlist(trip, rides, API_CONFIGURED));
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
    setGuide(undefined);
    setError(false);
    setResults(undefined);
    setText('');
    setNotice('');
    silence();
  }
  function send(value: string) {
    if (!value.trim()) return;
    if (/[\u0900-\u097f]/.test(value)) setHindi(true);
    const advice = guidance(value);
    if (advice) {
      silence();
      setGuide(advice);
      setLast(value.trim());
      setText('');
      setNotice('');
      scroll.current?.scrollTo({ y: 0 });
      return;
    }
    setGuide(undefined);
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
    if (
      predict(value) === 'fare' &&
      (!next.notice || next.notice.startsWith('I couldn')) &&
      !/earliest|नहीं|\b(not|nahi|nahin)\b/i.test(value)
    ) {
      next.q.cheapest = true;
      if (next.notice.startsWith('I couldn'))
        next.notice = 'I’ll show total fares for all passengers, lowest first.';
    }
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
      ? [...modes.map((k) => categoryMeta[k].label), 'Any transport']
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
        {(fields.some((k) => q[k] !== undefined) || q.budgetPaise || q.cheapest) && (
          <View style={{ backgroundColor: t.surface, borderRadius: 18, padding: 14, gap: 6 }}>
            <Text style={{ color: t.sub, fontSize: 13 }}>YOUR TRIP · TAP TO CHANGE</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {q.budgetPaise !== undefined &&
                chip('Total ≤ ' + rupees(q.budgetPaise) + ' ×', () => send('remove budget'))}
              {q.cheapest && chip('Lowest fare first ×', () => send('earliest'))}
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
            <Text style={{ color: '#f1efff' }}>
              Tell me your trip or ask about a booking. Try “sabse sasti ride under ₹500”.
            </Text>
          )}
        </View>
        {guide && (
          <View style={{ gap: 8 }}>
            {chip(guide[1], () => navigation.navigate('Tabs', { screen: guide[0] }), true)}
            {chip('Continue trip search', () => setGuide(undefined))}
          </View>
        )}
        {!guide && (
          <>
            {!!notice && (
              <Text accessibilityLiveRegion="polite" style={{ color: t.text }}>
                {notice}
              </Text>
            )}
            {field === 'to' && !last && (
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {['Track my ride', 'Publish my ride', 'My bookings', 'Saved routes'].map((label) =>
                  chip(label, () => send(label)),
                )}
              </View>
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
                Within 25 km of each city centre. Review and confirm your booking. Pay after the ride.
              </Text>
            )}
            {results?.map((r, i) =>
              r.isDemo ? (
                <View
                  key={r.listingId}
                  style={{ padding: 16, backgroundColor: t.surface, borderRadius: 14, gap: 8 }}
                >
                  <Text style={{ color: t.text, fontWeight: '700' }}>
                    Demo · {categoryMeta[r.category].label} · {r.origin} → {r.destination}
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
          </>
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
        {!listening && <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
          {chip(offline?'Offline only ✓':'Offline only',()=>{setOffline(!offline);voiceFail('')},offline)}
          {chip('Keyboard',()=>input.current?.focus())}
          {blocked && !!voiceError && chip('Open Settings',()=>void Linking.openSettings().catch(()=>voiceFail('Open MoveOn permissions in phone settings.')))}
        </View>}
        {!!voiceError && <Text accessibilityRole="alert" style={{color:t.danger}}>{voiceError}</Text>}
        <Text style={{ fontSize: 12, color: t.sub }}>
          {listening
            ? 'Listening… Tap Stop, check the words, then send.'
            : offline?'On-device speech only':'Speak uses your phone’s speech service. Audio may be processed online.'}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {chip(listening ? 'Stop' : 'Speak', () => void listen(), listening)}
          <TextInput
            ref={input}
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
