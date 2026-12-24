import { MapPin } from './MapPin';
import { API_CONFIGURED } from '../config';
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { useTheme, palette } from '../theme';
import { Place, placeProvider } from '../places';

export function PlaceField({ label, value, onChange }: { label: string; value: Place | null; onChange: (p: Place | null) => void }) {
  const t = useTheme();
  const [text, setText] = useState('');
  const [options, setOptions] = useState<Place[]>([]);

  useEffect(() => {
    if (value || text.trim().length < 2) { setOptions([]); return; }
    let alive = true;
    placeProvider.search(text).then((r) => { if (alive) setOptions(r.slice(0, 5)); }).catch(() => { if (alive) setOptions([]); });
    return () => { alive = false; };
  }, [text, value]);

  return (
    <View>
      <TextInput
        value={value ? value.name : text}
        onChangeText={(v) => { if (value) onChange(null); setText(v); }}
        placeholder={label} placeholderTextColor={t.sub} accessibilityLabel={label}
        style={[s.input, { color: t.text, borderColor: value ? palette.successGreen : t.border }]}
      />
      {API_CONFIGURED && <MapPin label={label} value={value} onChange={p=>{setText('');setOptions([]);onChange(p)}}/>}
      {options.map((p) => (
        <Pressable key={p.name} onPress={() => { onChange(p); setText(''); setOptions([]); }} accessibilityRole="button" accessibilityLabel={`Choose ${p.name}`}
          style={[s.option, { borderColor: t.border }]}>
          <Text style={{ color: t.text }}>{p.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function SearchCard({ onSearch }: { onSearch: (q: { from: Place; to: Place; passengers: number }) => void }) {
  const t = useTheme();
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [passengers, setPassengers] = useState(1);
  const ready = !!from && !!to && (from.lat !== to.lat || from.lng !== to.lng);
  return (
    <View style={[s.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      <PlaceField label="Pickup city or pin" value={from} onChange={setFrom} />
      <PlaceField label="Destination city or pin" value={to} onChange={setTo} />
      <Text style={{ color: t.sub, fontSize: 12 }}>Choose a city first to start the map nearby.</Text>
      <View style={s.row}>
        <Text style={{ color: t.sub }}>Seats needed</Text>
        <View style={s.stepper}>
          <Pressable onPress={() => setPassengers(Math.max(1, passengers - 1))} accessibilityLabel="Fewer passengers" style={s.step}><Text style={{ color: t.text, fontSize: 20 }}>{'\u2212'}</Text></Pressable>
          <Text style={{ color: t.text, fontWeight: '600' }}>{passengers}</Text>
          <Pressable onPress={() => setPassengers(Math.min(6, passengers + 1))} accessibilityLabel="More passengers" style={s.step}><Text style={{ color: t.text, fontSize: 20 }}>+</Text></Pressable>
        </View>
      </View>
      <Pressable
        onPress={() => { if (from && to && ready) onSearch({ from, to, passengers }); }} disabled={!ready} accessibilityRole="button"
        style={({ pressed }) => [s.btn, { opacity: !ready ? 0.5 : pressed ? 0.9 : 1 }]}
      >
        <Text style={s.btnText}>Search  {'\u2192'}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 24, borderWidth: 1, padding: 16, gap: 10, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  input: { borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14, height: 48, fontSize: 16 },
  option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderBottomWidth: 1 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  btn: { backgroundColor: palette.deepIndigo, borderRadius: 16, height: 52, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
