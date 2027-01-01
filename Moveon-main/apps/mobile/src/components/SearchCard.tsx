import { api } from '../api/client';
import { RoutePreview } from './RoutePreview';
import Feather from '@expo/vector-icons/Feather';
import { MapPin } from './MapPin';
import { API_CONFIGURED } from '../config';
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { useTheme, palette } from '../theme';
import { Place, placeProvider } from '../places';

export function PlaceField({
  autoFocus = false,
  label,
  value,
  onChange,
}: {
  autoFocus?: boolean;
  label: string;
  value: Place | null;
  onChange: (p: Place | null) => void;
}) {
  const t = useTheme();
  const [text, setText] = useState('');
  const [options, setOptions] = useState<Place[]>([]);

  useEffect(() => {
    if (value || text.trim().length < 2) {
      setOptions([]);
      return;
    }
    let alive = true;
    const timer = setTimeout(
      () =>
        Promise.all([
          placeProvider.search(text),
          API_CONFIGURED && text.trim().length >= 3
            ? api<Place[]>('/map/suggest', { method: 'POST', body: { text } }).catch(() => [])
            : Promise.resolve([]),
        ])
          .then(([local, remote]) =>
            Array.from(new Map([...local, ...remote].map((p) => [p.name, p])).values()),
          )
          .then((r) => {
            if (alive) setOptions(r.slice(0, 5));
          })
          .catch(() => {
            if (alive) setOptions([]);
          }),
      350,
    );
    return () => {
      clearTimeout(timer);
      alive = false;
    };
  }, [text, value]);

  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 9,
          paddingHorizontal: 12,
          backgroundColor: t.bg,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: value ? t.primary : t.border,
        }}
      >
        <Feather name={label.startsWith('Pickup') ? 'circle' : 'map-pin'} size={18} color={t.primary} />
        <TextInput
          autoFocus={autoFocus}
          value={value ? value.name : text}
          onChangeText={(v) => {
            if (value) onChange(null);
            setText(v);
          }}
          placeholder={label}
          placeholderTextColor={t.sub}
          accessibilityLabel={label}
          style={{ flex: 1, minHeight: 48, color: t.text, fontSize: 16 }}
        />
        {(value || text.length > 0) && (
          <Pressable
            accessibilityLabel={'Clear ' + label}
            accessibilityRole="button"
            style={{ minWidth: 38, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
            onPress={() => {
              setText('');
              setOptions([]);
              onChange(null);
            }}
          >
            <Feather name="x" size={18} color={t.sub} />
          </Pressable>
        )}
      </View>
      {options.map((p) => (
        <Pressable
          key={p.name}
          onPress={() => {
            onChange(p);
            setText('');
            setOptions([]);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Choose ${p.name}`}
          style={[s.option, { borderColor: t.border }]}
        >
          <Text style={{ color: t.text }}>{p.name}</Text>
        </Pressable>
      ))}
      {!value && text.trim().length >= 2 && !options.length && (
        <Text style={{ color: t.sub, paddingVertical: 6 }}>
          No matching city. Try a nearby city or use the map.
        </Text>
      )}
      {API_CONFIGURED && (
        <MapPin
          label={label}
          value={value}
          onChange={(p) => {
            setText('');
            setOptions([]);
            onChange(p);
          }}
        />
      )}
    </View>
  );
}

export function SearchCard({
  onSearch,
}: {
  onSearch: (q: { from: Place; to: Place; passengers: number }) => void;
}) {
  const t = useTheme();
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [passengers, setPassengers] = useState(1);
  const ready = !!from && !!to && (from.lat !== to.lat || from.lng !== to.lng);
  return (
    <View style={[s.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={s.row}>
        <Text style={{ color: t.text, fontWeight: '700', fontSize: 17 }}>Your route</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Swap pickup and destination"
          disabled={!from || !to}
          style={{ minHeight: 44, alignItems: 'center', flexDirection: 'row', gap: 6 }}
          onPress={() => {
            setFrom(to);
            setTo(from);
          }}
        >
          <Feather name="repeat" size={16} color={from && to ? t.primary : t.sub} />
          <Text style={{ fontWeight: '600', color: from && to ? t.primary : t.sub }}>Swap</Text>
        </Pressable>
      </View>
      <PlaceField label="Pickup city or address" value={from} onChange={setFrom} />
      <PlaceField label="Destination city or address" value={to} onChange={setTo} />
      {from && to && ready && <RoutePreview points={[from, to]} />}
      {from && to && !ready && <Text style={{ color: t.danger }}>Choose a different destination.</Text>}
      <View style={s.row}>
        <Text style={{ color: t.sub }}>Seats needed</Text>
        <View style={s.stepper}>
          <Pressable
            onPress={() => setPassengers(Math.max(1, passengers - 1))}
            accessibilityLabel="Fewer passengers"
            style={s.step}
          >
            <Text style={{ color: t.text, fontSize: 20 }}>{'\u2212'}</Text>
          </Pressable>
          <Text style={{ color: t.text, fontWeight: '600' }}>{passengers}</Text>
          <Pressable
            onPress={() => setPassengers(Math.min(6, passengers + 1))}
            accessibilityLabel="More passengers"
            style={s.step}
          >
            <Text style={{ color: t.text, fontSize: 20 }}>+</Text>
          </Pressable>
        </View>
      </View>
      <Pressable
        onPress={() => {
          if (from && to && ready) onSearch({ from, to, passengers });
        }}
        disabled={!ready}
        accessibilityRole="button"
        style={({ pressed }) => [s.btn, { opacity: !ready ? 0.5 : pressed ? 0.9 : 1 }]}
      >
        <Text style={s.btnText}>Find rides {'\u2192'}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  input: { borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14, height: 48, fontSize: 16 },
  option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderBottomWidth: 1 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  btn: {
    backgroundColor: palette.deepIndigo,
    borderRadius: 16,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
