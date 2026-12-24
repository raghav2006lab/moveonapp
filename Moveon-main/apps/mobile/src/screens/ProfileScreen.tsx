import { TripOverview } from '../components/TripOverview';
import { Community } from '../components/Community';
import { PersonalInfo } from '../components/RideSetup';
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
  const [balance, setBalance] = React.useState<number>();
  const [docs, setDocs] = React.useState(configured ? ([] as typeof demo) : demo);
  const [error, setError] = React.useState('');
  useFocusEffect(
    React.useCallback(() => {
      if (!configured) return;
      let active = true;
      api<{ available: number }>('/wallet')
        .then((w) => {
          if (active) {
            setBalance(w.available);
            setError('');
          }
        })
        .catch((e) => {
          if (active)
            setError(e.status === 404 ? 'Wallet unavailable in this preview.' : 'Could not refresh balance.');
        });
      api<{ documents: { doc_type: string; status: string }[] }>('/verification/status')
        .then((v) => {
          if (active) setDocs(v.documents.map((d) => ({ name: d.doc_type, status: d.status })));
        })
        .catch(() => {
          if (active) setDocs([]);
        });
      return () => {
        active = false;
      };
    }, [configured]),
  );
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, gap: 14, paddingBottom: 40 }}
    >
      <Text style={{ color: t.text, fontSize: 24, fontWeight: '800' }}>Profile</Text>
      <Text style={{ color: t.sub, fontSize: 12 }}>
        {configured
          ? 'Connected to the MoveOn server'
          : 'Demo mode: sample data only, not connected to a server'}
      </Text>
      {configured && <TripOverview />}
      {configured && <PersonalInfo ready={() => {}} />}
      {configured && <Community />}
      <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>Cashback wallet</Text>
      {configured ? (
        <Text style={{ color: t.text }}>
          {error || (balance === undefined ? 'Loading…' : rupees(balance) + ' available')}
        </Text>
      ) : (
        <CashbackBanner state="ELIGIBLE" />
      )}
      {docs.length > 0 && (
        <>
          <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>Verification</Text>
          <Text style={{ color: t.sub, fontSize: 12 }}>
            A verified badge appears only after review is approved. Verification is not a substitute for legal
            approval or permits.
          </Text>
          {docs.map((d, i) => (
            <View
              key={d.name + i}
              style={{
                backgroundColor: t.surface,
                borderColor: t.border,
                borderWidth: 1,
                borderRadius: 14,
                padding: 14,
                flexDirection: 'row',
                justifyContent: 'space-between',
              }}
            >
              <Text style={{ color: t.text }}>{d.name}</Text>
              <Text style={{ color: t.sub }}>{d.status.replace('_', ' ')}</Text>
            </View>
          ))}
        </>
      )}
      {configured ? (
        <Pressable
          onPress={() => {
            void signOut();
          }}
          accessibilityRole="button"
          style={{
            minHeight: 48,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: t.border,
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 8,
          }}
        >
          <Text style={{ color: t.text, fontWeight: '700' }}>Sign out</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
