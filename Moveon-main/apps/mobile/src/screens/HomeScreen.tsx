import React, { useState } from 'react';
import { Pressable, ScrollView, View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme, CategoryKey, categoryMeta } from '../theme';
import { SearchCard } from '../components/SearchCard';
import { CategoryCard } from '../components/CategoryCard';
import { CashbackBanner } from '../components/CashbackBanner';
import { demoRoutes, demoRides, DEMO_LABEL } from '../data/demo';
import type { RootStackParamList } from '../navigation/types';

const cats: CategoryKey[] = ['CAR_POOL', 'TAXI', 'BUS', 'BIKE_POOL', 'OFFICE_COMMUTE'];

export function HomeScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [category, setCategory] = useState<CategoryKey | undefined>(undefined);
  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 32, paddingHorizontal: 16, gap: 20 }} keyboardShouldPersistTaps="handled">
      <View>
        <Text style={{ color: t.sub, fontSize: 14 }}>{'\u{1F4CD}'} Current location</Text>
        <Text style={{ color: t.text, fontSize: 28, fontWeight: '800' }}>Where are we going?</Text>
      </View>

      <Pressable accessibilityRole="button" onPress={() => nav.navigate('Assistant')}
        style={{padding:18,backgroundColor:'#CFEAFF',borderRadius:20,flexDirection:'row',alignItems:'center',gap:12}}>
        <Text style={{fontSize:28,color:'#1260A5'}}>✦</Text>
        <View style={{flex:1,gap:4}}>
          <Text style={{color:'#103B65',fontSize:18,fontWeight:'800'}}>Ask MoveOn AI</Text>
          <Text style={{color:'#29577E',fontSize:14}}>Speak or type. I’ll help you find a ride.</Text>
        </View>
        <Text style={{color:'#103B65',fontSize:24}}>→</Text>
      </Pressable>

      <SearchCard onSearch={({ from, to, passengers }) => nav.navigate('Results', { from, to, passengers, category })} />

      <View style={{ gap: 8 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {cats.map((c) => <CategoryCard key={c} category={c} onPress={() => setCategory(category === c ? undefined : c)} />)}
        </ScrollView>
        <Text style={{ color: t.sub, fontSize: 12 }}>
          {category ? `Searching only in ${categoryMeta[category].label}. Tap it again to search all types.` : 'Tap a type to search only in it, or leave all unselected.'}
        </Text>
      </View>

      <CashbackBanner state="ELIGIBLE" />

      <Section title="Popular routes" note={DEMO_LABEL}>
        {demoRoutes.map((r) => (
          <View key={r.id} style={[s.item, { backgroundColor: t.surface, borderColor: categoryMeta[r.category].color }]}>
            <Text style={{ color: t.text, fontWeight: '700' }}>{r.from} {'\u2192'} {r.to}</Text>
            <Text style={{ color: t.sub }}>{categoryMeta[r.category].label} {'\u00b7'} from {'\u20b9'}{r.price}</Text>
          </View>
        ))}
      </Section>

      <Section title="Rides near you" note={DEMO_LABEL}>
        {demoRides.map((r) => (
          <View key={r.id} style={[s.item, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Text style={{ color: t.text, fontWeight: '700' }}>{r.from} {'\u2192'} {r.to} {'\u00b7'} {r.time}</Text>
            <Text style={{ color: t.sub }}>{r.publisher} {r.verified ? '\u2714 Verified' : '\u00b7 Not verified'} {'\u00b7'} {'\u2605'} {r.rating} {'\u00b7'} {'\u20b9'}{r.price}</Text>
          </View>
        ))}
      </Section>

      <Section title="Safety & trust">
        <Text style={{ color: t.sub }}>Verified profiles, Trip OTP, live trip sharing and SOS are built into every journey.</Text>
      </Section>
    </ScrollView>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>{title}</Text>
        {note ? <Text style={{ color: t.sub, fontSize: 12 }}>{note}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const s = StyleSheet.create({ item: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 2 } });
