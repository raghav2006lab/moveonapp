import { RideMessages } from '../components/RideInbox';
import { Community } from '../components/Community';
import { DriverPanel } from '../components/DriverPanel';
import React from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { rupees } from '../format';
import { ScrollView, View, Text, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { CashbackBanner } from '../components/CashbackBanner';
import { useAuth } from '../auth/AuthContext';

const demo = [
  { name: 'Identity', status: 'NOT_SUBMITTED' },
  { name: 'Driving licence', status: 'NOT_SUBMITTED' },
  { name: 'Vehicle registration', status: 'NOT_SUBMITTED' },
  { name: 'Insurance', status: 'NOT_SUBMITTED' },
];

export function ProfileScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { configured, signOut } = useAuth();
  const [balance,setBalance] = React.useState<number>();
  const [docs,setDocs] = React.useState(configured ? [] as typeof demo : demo);
  const [error,setError] = React.useState('');
  useFocusEffect(React.useCallback(() => {
    if (!configured) return;
    let active = true;
    Promise.all([api<{available:number}>('/wallet'),api<{documents:{doc_type:string;status:string}[]}>('/verification/status')])
      .then(([wallet,verification]) => {
        if (!active) return;
        setBalance(wallet.available);
        setDocs(verification.documents.map(d=>({name:d.doc_type,status:d.status})));
        setError('');
      }).catch(()=>{if(active) setError('Could not refresh account details.');});
    return () => {active=false;};
  },[configured]));
  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, gap: 14, paddingBottom: 40 }}>
      <Text style={{ color: t.text, fontSize: 24, fontWeight: '800' }}>Profile</Text>
      <Text style={{ color: t.sub, fontSize: 12 }}>{configured ? 'Connected to the MoveOn server' : 'Demo mode: sample data only, not connected to a server'}</Text>
      {configured && <RideMessages />}
      {configured && <DriverPanel />}
      {configured && <Community />}
      <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>Cashback wallet</Text>
      {configured ? <Text style={{color:t.text}}>{error || (balance===undefined?'Loading…':rupees(balance)+' available')}</Text> : <CashbackBanner state="ELIGIBLE" />}
      <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>Verification</Text>
      <Text style={{ color: t.sub, fontSize: 12 }}>A verified badge appears only after review is approved. Verification is not a substitute for legal approval or permits.</Text>
      {docs.map((d,i) => (
        <View key={d.name+i} style={{ backgroundColor: t.surface, borderColor: t.border, borderWidth: 1, borderRadius: 14, padding: 14, flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ color: t.text }}>{d.name}</Text>
          <Text style={{ color: t.sub }}>{d.status.replace('_', ' ')}</Text>
        </View>
      ))}
      {configured ? (
        <Pressable onPress={() => { void signOut(); }} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.border, alignItems: 'center', justifyContent: 'center', marginTop: 8 }}>
          <Text style={{ color: t.text, fontWeight: '700' }}>Sign out</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
