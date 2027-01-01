import React, { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from './auth/AuthContext';
import { api } from './api/client';
import { useTheme } from './theme';
import { LoginScreen } from './screens/LoginScreen';
import { DriverHome } from './DriverHome';
import { DriverOnboarding } from './DriverOnboarding';
import { Dispatch } from './Dispatch';
import { Button } from './components/Controls';
export function DriverGate() {
  const { status, configured, signOut } = useAuth();
  const [mode, selectMode] = useState('');
  const [retry, reload] = useState(0);
  useEffect(() => {
    if (status !== 'signedIn') return;
    let active = true;
    api<{ mode: string; driverApplications?: boolean }>('/health')
      .then((r) => {
        if (active) selectMode(r.mode === 'full' && r.driverApplications ? 'applications' : r.mode);
      })
      .catch(() => {
        if (active) selectMode('unavailable');
      });
    return () => {
      active = false;
    };
  }, [status, retry]);
  const t = useTheme();
  if (status === 'signedIn' && mode === 'applications') return <DriverOnboarding />;
  if (status === 'signedIn' && mode === 'ride-preview')
    return <DriverHome>{(profile, edit) => <Dispatch profile={profile} edit={edit} />}</DriverHome>;
  if (configured && status === 'signedOut') return <LoginScreen />;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Text style={{ color: t.primary, fontSize: 26, fontWeight: '800' }}>MoveOn Driver</Text>
        <Text style={{ color: t.text }}>
          {mode === 'ride-preview'
            ? 'Test rides only · No real payments or emergency services'
            : 'Driver access'}
        </Text>
        {!configured ? (
          <Text style={{ color: t.text }}>Set the preview API address to sign in.</Text>
        ) : status === 'signedIn' ? (
          <>
            <>
              <Text style={{ color: t.text }}>
                {mode ? 'Driver applications are unavailable on this server.' : 'Connecting…'}
              </Text>
              <Button title="Retry" onPress={() => reload(retry + 1)} />
            </>
            <Button title="Sign out" onPress={signOut} />
          </>
        ) : (
          <Text style={{ color: t.text }}>Restoring session…</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
