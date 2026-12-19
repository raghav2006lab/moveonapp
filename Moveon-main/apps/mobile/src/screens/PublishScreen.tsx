import React, { useMemo, useState } from 'react';
import { ScrollView, View, Text, TextInput, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, palette, categoryMeta, CategoryKey } from '../theme';
import { FeeBreakdown } from '../components/FeeBreakdown';
import { previewPlatformFee, DEFAULT_FEE_RULES, inr } from '@moveon/shared';

const publishable: Exclude<CategoryKey, 'BUS'>[] = ['CAR_POOL', 'TAXI', 'BIKE_POOL', 'OFFICE_COMMUTE'];

export function PublishScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [cat, setCat] = useState<Exclude<CategoryKey, 'BUS'>>('CAR_POOL');
  const [amount, setAmount] = useState('600');
  const [seats, setSeats] = useState(1);

  const preview = useMemo(() => {
    const rupees = Number(amount);
    if (!Number.isFinite(rupees) || rupees < 0) return null;
    return previewPlatformFee({ category: cat, rule: DEFAULT_FEE_RULES[cat], amount: inr(rupees) * (cat === 'TAXI' ? seats : 1), seats });
  }, [amount, cat, seats]);

  const feeLabel = cat === 'TAXI' ? 'Platform fee (₹20 per completed seat)' : 'Platform fee (5%)';
  const gross = inr(Number(amount) || 0) * (cat === 'TAXI' ? seats : 1);

  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 40, gap: 16 }}>
      <Text style={{ color: t.text, fontSize: 24, fontWeight: '800' }}>Publish a journey</Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {publishable.map((c) => (
          <Pressable key={c} onPress={() => setCat(c)} accessibilityRole="button" accessibilityState={{ selected: cat === c }}
            style={{ paddingHorizontal: 14, height: 44, justifyContent: 'center', borderRadius: 999, backgroundColor: cat === c ? categoryMeta[c].color : t.surface, borderWidth: 1, borderColor: categoryMeta[c].color }}>
            <Text style={{ color: cat === c ? '#fff' : t.text, fontWeight: '600' }}>{categoryMeta[c].label}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={{ color: t.sub }}>{cat === 'CAR_POOL' ? 'Lawful private cost-sharing only — not a commercial taxi service.' : cat === 'TAXI' ? 'Only verified commercial drivers with valid permits can publish taxi services.' : cat === 'BIKE_POOL' ? 'Available only in cities where bike pooling is legally permitted.' : 'Recurring commute contribution.'}</Text>

      <TextInput value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="Amount (₹)" placeholderTextColor={t.sub}
        accessibilityLabel="Contribution amount in rupees" style={{ borderWidth: 1, borderColor: t.border, color: t.text, borderRadius: 14, height: 52, paddingHorizontal: 14, fontSize: 18 }} />

      {cat === 'TAXI' && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Text style={{ color: t.text }}>Seats booked (example)</Text>
          <Pressable onPress={() => setSeats(Math.max(1, seats - 1))} style={{ padding: 12 }} accessibilityLabel="Fewer seats"><Text style={{ color: t.text, fontSize: 20 }}>−</Text></Pressable>
          <Text style={{ color: t.text, fontWeight: '700' }}>{seats}</Text>
          <Pressable onPress={() => setSeats(Math.min(7, seats + 1))} style={{ padding: 12 }} accessibilityLabel="More seats"><Text style={{ color: t.text, fontSize: 20 }}>+</Text></Pressable>
        </View>
      )}

      {preview && (
        <FeeBreakdown
          title="What you earn (shown before publishing)"
          rows={[
            { label: 'Listed amount', amountPaise: gross },
            { label: feeLabel, amountPaise: preview.platformFee, negative: true },
            { label: 'You receive', amountPaise: preview.publisherReceives, bold: true },
          ]}
        />
      )}
      <Text style={{ color: t.sub, fontSize: 12 }}>Fees apply only to successfully completed bookings. Before any separately applicable adjustments.</Text>

      <Pressable accessibilityRole="button" style={{ backgroundColor: palette.deepIndigo, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>Preview & publish</Text>
      </Pressable>
    </ScrollView>
  );
}
