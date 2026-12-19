import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../theme';
import { palette } from '../theme';

/**
 * Cashback banner. Shows ONLY truthful states. 'EARNED' is shown only after the
 * backend reports a verified credit — never right after booking or payment.
 */
export type CashbackUiState = 'ELIGIBLE' | 'PENDING_COMPLETION' | 'EARNED' | 'NOT_ELIGIBLE';

const copy: Record<CashbackUiState, { title: string; body: string }> = {
  ELIGIBLE: { title: '₹100 welcome cashback', body: 'Complete your first paid journey to earn it.' },
  PENDING_COMPLETION: { title: '₹100 cashback pending', body: 'Credited after your journey is completed and verified.' },
  EARNED: { title: '₹100 cashback earned', body: 'Added to your wallet. Use it on a future booking.' },
  NOT_ELIGIBLE: { title: 'Welcome cashback used', body: 'This one-time offer has already been applied.' },
};

export function CashbackBanner({ state }: { state: CashbackUiState }) {
  const t = useTheme();
  const c = copy[state];
  const bg = state === 'EARNED' ? palette.freshMint : palette.deepIndigo;
  const fg = state === 'EARNED' ? palette.midnightNavy : '#fff';
  return (
    <View style={[s.box, { backgroundColor: bg }]} accessibilityRole="summary">
      <Text style={[s.title, { color: fg }]}>{c.title}</Text>
      <Text style={[s.body, { color: fg }]}>{c.body}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  box: { borderRadius: 20, padding: 16, marginVertical: 8 },
  title: { fontSize: 18, fontWeight: '700' },
  body: { fontSize: 14, marginTop: 4, opacity: 0.9 },
});
