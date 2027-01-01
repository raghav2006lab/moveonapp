import React from 'react';
import { View, Text, Pressable, ScrollView } from 'react-native';
import { palette, useTheme } from '../theme';
import type { SeatCell, SeatMap } from '../api/bookings';

const SIZE = 48;

/**
 * Bus seat map. Each seat says its state in words and symbols as well as colour: free, picked (✓) or taken (✕).
 * A seat that is not free cannot be picked.
 */
export function SeatPicker({
  map,
  selected,
  max,
  onToggle,
}: {
  map: SeatMap;
  selected: string[];
  max: number;
  onToggle: (label: string) => void;
}) {
  const t = useTheme();
  const [deck, pick] = React.useState<1 | 2>(1);
  const state = new Map(map.seats.map((s) => [s.label, s.state] as const));
  const cells: SeatCell[] =
    map.layout ??
    map.seats.map((s, i) => ({
      label: s.label,
      deck: 1 as const,
      row: Math.floor(i / 4) + 1,
      col: (i % 4) + 1,
      kind: 'SEAT' as const,
    }));
  const decks = ([1, 2] as const).filter((d) => cells.some((c) => c.deck === d));

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ color: t.sub, fontSize: 12 }}>Free · ✓ Your pick · ✕ Taken or not for sale</Text>
      {decks.length > 1 && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {decks.map((d) => (
            <Pressable
              key={d}
              onPress={() => pick(d)}
              accessibilityRole="tab"
              accessibilityState={{ selected: d === deck }}
              style={{ padding: 14, borderRadius: 14, backgroundColor: d === deck ? t.primary : t.soft }}
            >
              <Text style={{ color: d === deck ? 'white' : t.text }}>
                {d === 1 ? 'Lower deck' : 'Upper deck'}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {decks
        .filter((d) => decks.length === 1 || d === deck)
        .map((d) => {
          const inDeck = cells.filter((c) => c.deck === d);
          const rows = Array.from(new Set(inDeck.map((c) => c.row))).sort((a, b) => a - b);
          const maxCol = Math.max(...inDeck.map((c) => c.col));
          return (
            <ScrollView horizontal key={d} contentContainerStyle={{ flexDirection: 'column', gap: 6 }}>
              {decks.length > 1 ? (
                <Text style={{ color: t.text, fontWeight: '700' }}>
                  {d === 1 ? 'Lower deck' : 'Upper deck'}
                </Text>
              ) : null}
              {rows.map((r) => (
                <View key={r} style={{ flexDirection: 'row', gap: 6 }}>
                  {Array.from({ length: maxCol }, (_, i) => i + 1).map((col) => {
                    const c = inDeck.find((x) => x.row === r && x.col === col);
                    if (!c) return <View key={col} style={{ width: SIZE, height: SIZE }} />;
                    const st = state.get(c.label) ?? 'UNAVAILABLE';
                    const picked = selected.includes(c.label);
                    const free = st === 'AVAILABLE';
                    const blocked = !picked && (!free || selected.length >= max);
                    return (
                      <Pressable
                        key={col}
                        disabled={blocked}
                        onPress={() => onToggle(c.label)}
                        accessibilityRole="button"
                        accessibilityLabel={`Seat ${c.label}, ${picked ? 'picked' : free ? 'free' : 'taken'}`}
                        accessibilityState={{ selected: picked, disabled: blocked }}
                        style={{
                          width: SIZE,
                          height: c.kind === 'SLEEPER' ? SIZE * 1.65 : SIZE,
                          borderRadius: c.kind === 'SLEEPER' ? 8 : 12,
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderWidth: 1.5,
                          borderColor: picked ? palette.deepIndigo : t.border,
                          backgroundColor: picked ? palette.deepIndigo : t.surface,
                          opacity: !free && !picked ? 0.45 : 1,
                        }}
                      >
                        <Text style={{ color: picked ? '#fff' : t.text, fontWeight: '700' }}>{c.label}</Text>
                        <Text style={{ color: picked ? '#fff' : t.sub, fontSize: 10 }}>
                          {picked ? '✓' : free ? ' ' : '✕'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
          );
        })}
    </View>
  );
}
