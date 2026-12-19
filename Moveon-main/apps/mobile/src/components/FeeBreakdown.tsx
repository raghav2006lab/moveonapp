import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../theme';

export interface FeeRow { label: string; amountPaise: number; negative?: boolean; bold?: boolean }
const fmt = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Transparent fee breakdown used in publish preview and checkout. */
export function FeeBreakdown({ rows, title }: { rows: FeeRow[]; title?: string }) {
  const t = useTheme();
  return (
    <View style={[s.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      {title ? <Text style={[s.title, { color: t.text }]}>{title}</Text> : null}
      {rows.map((r) => (
        <View key={r.label} style={s.row}>
          <Text style={{ color: r.bold ? t.text : t.sub, fontWeight: r.bold ? '700' : '400' }}>{r.label}</Text>
          <Text style={{ color: t.text, fontWeight: r.bold ? '700' : '500' }}>{r.negative ? '−' : ''}{fmt(r.amountPaise)}</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  title: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
