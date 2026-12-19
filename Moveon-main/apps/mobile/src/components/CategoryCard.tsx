import React from 'react';
import { Pressable, Text, View, StyleSheet } from 'react-native';
import { categoryMeta, CategoryKey, useTheme } from '../theme';

export function CategoryCard({ category, onPress }: { category: CategoryKey; onPress?: () => void }) {
  const t = useTheme();
  const m = categoryMeta[category];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${m.label}. ${m.blurb}`}
      style={({ pressed }) => [s.card, { backgroundColor: t.surface, borderColor: m.color, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      <View style={[s.badge, { backgroundColor: m.color + '22' }]}><Text style={s.icon}>{m.icon}</Text></View>
      <Text style={[s.label, { color: t.text }]}>{m.label}</Text>
      <Text style={[s.blurb, { color: t.sub }]} numberOfLines={2}>{m.blurb}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { width: 150, borderRadius: 20, borderWidth: 1.5, padding: 14, marginRight: 12 },
  badge: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  icon: { fontSize: 26 },
  label: { fontSize: 16, fontWeight: '700' },
  blurb: { fontSize: 12, marginTop: 2 },
});
