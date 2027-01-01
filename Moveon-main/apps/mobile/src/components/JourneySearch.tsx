import React, { useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, SafeAreaView, Platform } from 'react-native';
import Picker from '@react-native-community/datetimepicker';
import Feather from '@expo/vector-icons/Feather';
import { useTheme } from '../theme';
import { PlaceField } from './SearchCard';
import { Choice } from './Controls';
import { Place } from '../places';
import { dateIST, formatDeparture } from '../format';
import { RootStackParamList } from '../navigation/types';
import { RoutePreview } from './RoutePreview';

type Query = RootStackParamList['Results'];
type Stop = { label: string; value: Place | null; set: (p: Place) => void; recent?: Place[] };
export function StopRow({ label, value, set, recent = [] }: Stop) {
  const t = useTheme(),
    [open, show] = useState(false);
  const pick = (p: Place) => {
    set(p);
    show(false);
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + ' ' + (value?.name || 'City or place')}
        onPress={() => show(true)}
        style={{
          paddingVertical: 14,
          paddingLeft: 18,
          paddingRight: 54,
          borderBottomWidth: 1,
          borderColor: t.border,
        }}
      >
        <Text style={{ fontWeight: '700', fontSize: 14, color: t.sub }}>{label}</Text>
        <Text numberOfLines={2} style={{ fontSize: 19, fontWeight: '600', color: value ? t.text : t.sub }}>
          {value?.name || 'City or place'}
        </Text>
      </Pressable>
      {open && (
        <Modal visible animationType="slide" onRequestClose={() => show(false)}>
          <SafeAreaView
            style={{ flex: 1, backgroundColor: t.bg, paddingTop: Platform.OS === 'android' ? 24 : 0 }}
          >
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, gap: 12 }}>
              <Pressable
                accessibilityLabel="Back"
                onPress={() => show(false)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}
              >
                <Feather name="arrow-left" color={t.text} size={23} />
                <Text style={{ fontSize: 22, fontWeight: '800', color: t.text }}>{label}</Text>
              </Pressable>
              <PlaceField
                autoFocus
                label="Search city, street or landmark"
                value={null}
                onChange={(p) => p && pick(p)}
              />
              {recent.length > 0 && <Text style={{ color: t.sub, fontWeight: '700' }}>Recent places</Text>}
              {recent.map((p) => (
                <Pressable
                  key={p.lat + ',' + p.lng}
                  onPress={() => pick(p)}
                  style={{
                    flexDirection: 'row',
                    gap: 16,
                    borderBottomWidth: 1,
                    borderColor: t.border,
                    paddingVertical: 18,
                  }}
                >
                  <Feather name="clock" color={t.sub} size={20} />
                  <Text style={{ flex: 1, color: t.text, fontWeight: '600', fontSize: 17 }}>{p.name}</Text>
                  <Feather name="chevron-right" color={t.text} size={20} />
                </Pressable>
              ))}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      )}
    </>
  );
}
export function Weekdays({ days, set }: { days: number[]; set: (d: number[]) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap' }}>
      {[1, 2, 3, 4, 5, 6, 0].map((d) => (
        <Choice
          key={d}
          text={['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]}
          on={days.includes(d)}
          press={() => set(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}
        />
      ))}
    </View>
  );
}
export function JourneySearch({
  service,
  onSearch,
}: {
  service: 'Carpool' | 'Office commute' | 'Bus';
  onSearch: (q: Query) => void;
}) {
  const t = useTheme(),
    office = service === 'Office commute',
    car = service === 'Carpool';
  const [from, F] = useState<Place | null>(null),
    [to, T] = useState<Place | null>(null),
    [taxi, toggle] = useState(false),
    [n, N] = useState(1);
  const [history, remember] = useState<Query[]>([]),
    [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [date, D] = useState(dateIST()),
    [ret, R] = useState(''),
    [time, H] = useState(540),
    [mode, M] = useState('');
  const [draft, edit] = useState(new Date());
  const open = (key: string) => {
    edit(
      new Date(
        (key === 'return' ? ret || date : date) +
          'T' +
          String(Math.floor(time / 60)).padStart(2, '0') +
          ':' +
          String(time % 60).padStart(2, '0') +
          ':00+05:30',
      ),
    );
    M(key);
  };
  const changeDate = (d: string) => {
    D(d);
    if (ret < d) R('');
  };
  function commit(v: Date) {
    const stamp = new Date(+v + 19800000),
      d = stamp.toISOString().slice(0, 10);
    if (mode === 'time') H(stamp.getUTCHours() * 60 + stamp.getUTCMinutes());
    else if (mode === 'return') R(d);
    else changeDate(d);
    M('');
  }
  const picker = mode ? (
    <Picker
      mode={mode === 'time' ? 'time' : 'date'}
      value={draft}
      timeZoneName="Asia/Kolkata"
      minimumDate={
        mode === 'time' ? undefined : mode === 'return' ? new Date(date + 'T00:00:00+05:30') : new Date()
      }
      maximumDate={mode === 'time' ? undefined : new Date(Date.now() + 90 * 86400000)}
      display={Platform.OS === 'ios' ? 'spinner' : 'default'}
      onChange={(e, v) => {
        if (!v || e.type !== 'set') M('');
        else if (Platform.OS === 'ios') edit(v);
        else commit(v);
      }}
    />
  ) : null;
  const ok = from && to && (from.lat !== to.lat || from.lng !== to.lng) && (!office || days.length > 0);
  const recent = Array.from(
    new Map(history.flatMap((h) => [h.from, h.to]).map((p) => [p.lat + ',' + p.lng, p])).values(),
  );
  const strong = { fontSize: 17, fontWeight: '700' as const, color: t.text };
  const line = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    padding: 16,
    gap: 12,
    borderBottomWidth: 1,
    borderColor: t.border,
  };
  const short = (d: string) =>
    d === dateIST()
      ? 'Today'
      : d === dateIST(1)
        ? 'Tomorrow'
        : formatDeparture(d + 'T12:00:00+05:30').split(' · ')[0];
  function run() {
    if (!from || !to || !ok) return;
    const q: Query = {
      from,
      to,
      passengers: n,
      category: office ? 'OFFICE_COMMUTE' : car ? (taxi ? 'TAXI' : 'CAR_POOL') : 'BUS',
      date: office ? undefined : date,
      returnDate: office ? undefined : ret || undefined,
      weekdays: office ? days : undefined,
      startMinute: office ? Math.max(time - 45, 0) : undefined,
      endMinute: office ? Math.min(time + 46, 1440) : undefined,
    };
    remember([q, ...history.filter((h) => h.from.name !== from.name || h.to.name !== to.name)].slice(0, 5));
    onSearch(q);
  }
  return (
    <View style={{ gap: 12 }}>
      {car && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Choice text="Personal Car" on={!taxi} press={() => toggle(false)} />
          <Choice text="Taxi" on={taxi} press={() => toggle(true)} />
        </View>
      )}
      <View
        style={{
          borderRadius: 23,
          borderWidth: 2,
          borderColor: t.primary,
          backgroundColor: t.surface,
          overflow: 'hidden',
        }}
      >
        <StopRow label={office ? 'Home' : 'From'} value={from} set={F} recent={recent} />
        <StopRow label={office ? 'Office' : 'To'} value={to} set={T} recent={recent} />
        <Pressable
          accessibilityLabel="Swap locations"
          onPress={() => {
            F(to);
            T(from);
          }}
          style={{
            position: 'absolute',
            top: 52,
            right: 8,
            backgroundColor: t.soft,
            borderRadius: 25,
            padding: 13,
          }}
        >
          <Feather name="repeat" color={t.primary} size={20} />
        </Pressable>
        {office ? (
          <View style={{ gap: 12, padding: 16 }}>
            <Pressable onPress={() => open('time')}>
              <Text style={{ color: t.sub }}>Departure · within 45 minutes</Text>
              <Text style={strong}>
                {String(Math.floor(time / 60)).padStart(2, '0')}:{String(time % 60).padStart(2, '0')} IST
              </Text>
            </Pressable>
            <Weekdays days={days} set={setDays} />
          </View>
        ) : (
          <>
            <View style={line}>
              <Pressable style={{ flex: 1 }} onPress={() => open('date')}>
                <Text style={{ color: t.sub }}>Departure</Text>
                <Text style={strong}>{short(date)}</Text>
              </Pressable>
              <Pressable
                style={{ flex: 1, borderLeftWidth: 1, borderColor: t.border, paddingLeft: 16 }}
                onPress={() => open('return')}
              >
                <Text style={{ color: t.sub }}>Return</Text>
                <Text style={{ ...strong, color: ret ? t.text : t.sub }}>{ret ? short(ret) : 'Date'}</Text>
              </Pressable>
              {ret && (
                <Pressable accessibilityLabel="Clear return" hitSlop={12} onPress={() => R('')}>
                  <Feather name="x" size={19} color={t.text} />
                </Pressable>
              )}
            </View>
            {service === 'Bus' && (
              <View style={{ ...line, flexWrap: 'wrap' }}>
                {[0, 1].map((i) => (
                  <Choice
                    key={i}
                    text={i ? 'Tomorrow' : 'Today'}
                    on={date === dateIST(i)}
                    press={() => changeDate(dateIST(i))}
                  />
                ))}
                <Choice text="Calendar" on={date > dateIST(1)} press={() => open('date')} />
              </View>
            )}
          </>
        )}
        <View style={line}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.sub }}>Passengers</Text>
            <Text style={strong}>
              {n} passenger{n === 1 ? '' : 's'}
            </Text>
          </View>
          {[-1, 1].map((i) => (
            <Pressable
              key={i}
              accessibilityLabel={i < 0 ? 'Fewer passengers' : 'More passengers'}
              onPress={() => N(Math.max(1, Math.min(6, n + i)))}
              style={{ padding: 12, borderRadius: 24, backgroundColor: t.soft }}
            >
              <Feather name={i < 0 ? 'minus' : 'plus'} color={t.primary} size={20} />
            </Pressable>
          ))}
        </View>
        <Pressable
          disabled={!ok}
          accessibilityRole="button"
          accessibilityState={{ disabled: !ok }}
          onPress={run}
          style={{ backgroundColor: t.primary, padding: 18, opacity: ok ? 1 : 0.75 }}
        >
          <Text style={{ ...strong, textAlign: 'center', color: 'white' }}>Search</Text>
        </Pressable>
      </View>
      {!!from &&
        !!to &&
        (!ok ? (
          <Text style={{ color: t.danger }}>Select distinct stops and at least one commute day.</Text>
        ) : (
          <RoutePreview points={[from, to]} />
        ))}
      {history.length > 0 && <Text style={strong}>Recent searches</Text>}
      {history.map((h, i) => (
        <Pressable
          key={i}
          style={line}
          onPress={() => {
            F(h.from);
            T(h.to);
            N(h.passengers);
            toggle(h.category === 'TAXI');
            if (h.weekdays) setDays(h.weekdays);
            if (h.startMinute !== undefined && h.endMinute !== undefined)
              H(h.startMinute === 0 ? h.endMinute - 46 : h.startMinute + 45);
            if (h.date) changeDate(h.date < dateIST() ? dateIST() : h.date);
            R(h.returnDate && h.returnDate >= dateIST() ? h.returnDate : '');
          }}
        >
          <Feather name="clock" size={20} color={t.sub} />
          <View style={{ flex: 1 }}>
            <Text style={strong}>
              {h.from.name} → {h.to.name}
            </Text>
            <Text style={{ color: t.sub }}>
              {h.passengers} seat{h.passengers === 1 ? '' : 's'}
            </Text>
          </View>
          <Feather name="chevron-right" size={20} color={t.text} />
        </Pressable>
      ))}
      {Platform.OS === 'ios' && mode ? (
        <Modal transparent visible animationType="slide">
          <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0005' }}>
            <View style={{ backgroundColor: t.surface, padding: 22 }}>
              {picker}
              <View style={line}>
                <Choice text="Cancel" on={false} press={() => M('')} />
                <Choice text="Done" on press={() => commit(draft)} />
              </View>
            </View>
          </View>
        </Modal>
      ) : (
        picker
      )}
    </View>
  );
}
