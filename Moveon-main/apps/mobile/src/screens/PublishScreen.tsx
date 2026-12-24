import { DeparturePicker } from '../components/DeparturePicker';
import { formatDeparture } from '../format';
const nextHour = () => new Date(Math.ceil((Date.now()+3600000)/60000)*60000);
import React, { useMemo, useState } from 'react';
import { api, ApiError } from '../api/client';
import { API_CONFIGURED } from '../config';
import {PersonalInfo,Vehicles} from '../components/RideSetup';
import {PlaceField} from '../components/SearchCard';
import {allowLocation} from '../components/MapPin';
import { Place,CITIES } from '../places';
import { Alert, Button, ScrollView, View, Text, TextInput, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, palette, categoryMeta, CategoryKey } from '../theme';
import { FeeBreakdown } from '../components/FeeBreakdown';
import { previewPlatformFee, DEFAULT_FEE_RULES, inr } from '@moveon/shared';

const publishable: Exclude<CategoryKey, 'BUS'>[] = ['CAR_POOL', 'TAXI', 'BIKE_POOL', 'OFFICE_COMMUTE'];

export function PublishScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [cat, setCat] = useState<Exclude<CategoryKey, 'BUS'>>('CAR_POOL');
  const [exclusive, setExclusive] = useState(false);
  const [amount, setAmount] = useState('600');
  const [seats, setSeats] = useState(1);

  type Options = {
    cities: { id: string; name: string; state: string; category: string }[];
    vehicles: { id: string; label: string; type: string; commercial: boolean }[];
  };
  const [options, setOptions] = useState<Options>();
  const [cityId, city] = useState('');
  const [vehicleId, vehicle] = useState('');
  const [origin,pick]=useState<Place|null>(null);
  const [target,drop]=useState<Place|null>(null);
  const [complete,ready]=useState(false);
  const [departure, depart] = useState(nextHour);
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState(false);
  const load = () => api<Options>('/listings/options').then(setOptions)
    .catch(() => Alert.alert('Could not load cities and vehicles'));
  React.useEffect(() => { if (API_CONFIGURED) void load(); }, []);

  const cities = options?.cities.filter(c => c.category === cat) ?? [];
  async function publish() {
    const source = cities.find(c => c.id === cityId);
    const date = departure;
    if (!source || !vehicleId) return Alert.alert('Select a city and verified vehicle');
    if (date.getTime() <= Date.now() || date.getTime() > Date.now()+90*86400000)
      return Alert.alert('Choose a future departure within 90 days.');
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) return Alert.alert('Enter a valid price per seat');
    setBusy(true);
    try {
      if(!complete || !origin || !target || !await allowLocation())return;
      await api('/listings', { method: 'POST', body: {
        locationAllowed:true, category: cat, cityId, vehicleId, origin, dest: target, departsAt: date.toISOString(),
        allowsFullVehicle: cat === 'TAXI' && exclusive, totalSeats: seats, pricePerSeat: inr(Number(amount)),
      } });
      setPublished(true);
    } catch (e) { Alert.alert('Publication unconfirmed', e instanceof ApiError ? e.message : 'Check your listings before retrying.'); }
    finally { setBusy(false); }
  }

  const preview = useMemo(() => {
    const rupees = Number(amount);
    if (!Number.isFinite(rupees) || rupees < 0) return null;
    return previewPlatformFee({ category: cat, rule: {kind:'PERCENT',basisPoints:500}, amount: inr(rupees) * (seats), seats });
  }, [amount, cat, seats]);

  const feeLabel = 'Platform fee (5%)';
  const gross = inr(Number(amount) || 0) * (seats);

  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: t.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 40, gap: 16 }}>
      <Text style={{ color: t.text, fontSize: 24, fontWeight: '800' }}>Publish a journey</Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {publishable.map((c) => (
          <Pressable key={c} onPress={() => { setCat(c); setExclusive(false); city(''); pick(null); vehicle(''); setSeats(1); }} accessibilityRole="button" accessibilityState={{ selected: cat === c }}
            style={{ paddingHorizontal: 14, height: 44, justifyContent: 'center', borderRadius: 999, backgroundColor: cat === c ? categoryMeta[c].color : t.surface, borderWidth: 1, borderColor: categoryMeta[c].color }}>
            <Text style={{ color: cat === c ? '#fff' : t.text, fontWeight: '600' }}>{categoryMeta[c].label}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={{ color: t.sub }}>{cat === 'CAR_POOL' ? 'Lawful private cost-sharing only — not a commercial taxi service.' : cat === 'TAXI' ? 'Only verified commercial drivers with valid permits can publish taxi services.' : cat === 'BIKE_POOL' ? 'Available only in cities where bike pooling is legally permitted.' : 'Publish one commute departure.'}</Text>

      {API_CONFIGURED && <>
        <Text style={{ color: t.text }}>Departure service area</Text>
        {!options && <Button title="Reload options" onPress={load} />}
        {options && !cities.length && <Text style={{ color: t.sub }}>No enabled cities for this category.</Text>}
        {cities.map(c => <Button key={c.id} title={(cityId === c.id ? '✓ ' : '') + c.name + ', ' + c.state} onPress={() => {city(c.id);pick(CITIES.find(p=>p.name===c.name)??null)}} />)}
        <PlaceField label="Pickup" value={origin} onChange={pick}/>
        <PlaceField label="Destination" value={target} onChange={drop}/>
        <PersonalInfo ready={ready}/>
        <Vehicles cat={cat} key={cat} selected={vehicleId} select={vehicle}/>
        <Text style={{color:t.sub}}>Allow location while using MoveOn to publish. GPS only sets your pickup when you choose it.</Text>
      </>}
      <DeparturePicker value={departure} onChange={depart}/>
      <Text style={{ color: t.text }}>Price per seat (₹)</Text>
      <TextInput value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="Amount (₹)" placeholderTextColor={t.sub}
        accessibilityLabel="Contribution amount in rupees" style={{ borderWidth: 1, borderColor: t.border, color: t.text, borderRadius: 14, height: 52, paddingHorizontal: 14, fontSize: 18 }} />

      {cat !== 'BIKE_POOL' && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Text style={{ color: t.text }}>Available seats</Text>
          <Pressable onPress={() => setSeats(Math.max(1, seats - 1))} style={{ padding: 12 }} accessibilityLabel="Fewer seats"><Text style={{ color: t.text, fontSize: 20 }}>−</Text></Pressable>
          <Text style={{ color: t.text, fontWeight: '700' }}>{seats}</Text>
          <Pressable onPress={() => setSeats(Math.min(7, seats + 1))} style={{ padding: 12 }} accessibilityLabel="More seats"><Text style={{ color: t.text, fontSize: 20 }}>+</Text></Pressable>
        </View>
      )}

      {cat === 'TAXI' && <Pressable accessibilityRole="checkbox" accessibilityState={{checked:exclusive}}
        onPress={() => setExclusive(!exclusive)} style={{padding:14,backgroundColor:t.surface,borderRadius:12}}>
        <Text style={{color:t.text}}>{exclusive ? '☑' : '☐'} Allow whole-taxi booking at the combined seat price</Text>
      </Pressable>}
      {preview && (
        <FeeBreakdown
          title="Estimated earnings if all seats sell"
          rows={[
            { label: 'Listed amount', amountPaise: gross },
            { label: feeLabel, amountPaise: preview.platformFee, negative: true },
            { label: 'You receive', amountPaise: preview.publisherReceives, bold: true },
          ]}
        />
      )}
      <Text style={{ color: t.sub, fontSize: 12 }}>Fees apply only to successfully completed bookings. Before any separately applicable adjustments.</Text>

      <Pressable disabled={!API_CONFIGURED || busy} onPress={() => {
        if (published) { depart(nextHour()); setPublished(false); return; }
        if(!complete)return Alert.alert('Save your personal information first');
        if(!vehicleId)return Alert.alert('Submit a photo and select a verified vehicle');
        if(!cityId||!origin||!target||(origin.lat===target.lat&&origin.lng===target.lng))return Alert.alert('Select a service area and two different stops');
        if (departure.getTime() <= Date.now() || departure.getTime()>Date.now()+90*86400000) return Alert.alert('Choose a future departure within 90 days.');
        if (!Number.isFinite(Number(amount)) || Number(amount)<=0) return Alert.alert('Check your fare.');
        Alert.alert('Publish journey?', origin.name + ' → ' + target.name + '\n' + formatDeparture(departure.toISOString()) + ' IST\n' + seats + ' seat(s) · ₹' + amount + ' each', [{ text: 'Cancel' }, { text: 'Publish', onPress: publish }]);
      }} accessibilityRole="button" style={{ backgroundColor: palette.deepIndigo, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>{!API_CONFIGURED ? 'Demo · preview only' : busy ? 'Publishing…' : published ? 'Published · start another ride' : 'Review and publish'}</Text>
      </Pressable>
    </ScrollView>
  );
}
