import React from 'react';
import { View, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';

export function ExploreScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top + 12, paddingHorizontal: 16 }}>
      <Text style={{ color: t.text, fontSize: 24, fontWeight: '800' }}>Explore</Text>
      <Text style={{ color: t.sub, marginTop: 8 }}>Map + list discovery with filters (price, time, rating, detour, verified publishers) — coming in the next iteration.</Text>
    </View>
  );
}
