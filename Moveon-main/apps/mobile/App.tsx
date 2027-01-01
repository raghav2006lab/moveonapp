import { DriverGate } from './src/Instant';
import { InboxProvider } from './src/components/RideInbox';
import React from 'react';
import { ActivityIndicator, Text, View, useColorScheme, Modal } from 'react-native';

import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { RootNavigator } from './src/navigation/RootNavigator';
import { ThemeProvider, palette, Preview } from './src/theme';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import { api } from './src/api/client';
import { LoginScreen } from './src/screens/LoginScreen';

/** Demo mode (no server address) skips sign in. Guest navigation survives sign-in. */
function Gate() {
  const { status, configured, login, promptLogin, session } = useAuth();
  const [testing, setTesting] = React.useState(process.env.EXPO_PUBLIC_APP_VARIANT==='passenger');
  React.useEffect(() => {
    if (!configured) return;
    let active = true;
    api<{ mode?: string }>('/health')
      .then((r) => {
        if (active) setTesting(r.mode === 'ride-preview');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [configured, status]);
  if (process.env.EXPO_PUBLIC_APP_VARIANT === 'driver') return <DriverGate key={session} />;
  if (!configured)
    return (
      <NavigationContainer>
        <RootNavigator />
      </NavigationContainer>
    );
  if (status === 'loading')
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: palette.midnightNavy,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator color="#fff" />
      </View>
    );

  return (
    <Preview.Provider value={testing}>
      <View style={{ flex: 1 }}>
        <InboxProvider key={session}>
          <NavigationContainer>
            <RootNavigator />
          </NavigationContainer>
        </InboxProvider>
        {login && status === 'signedOut' && (
          <Modal visible animationType="slide" onRequestClose={() => promptLogin(false)}>
            <LoginScreen />
          </Modal>
        )}
        {testing && (
          <Text
            accessibilityRole="alert"
            style={{
              backgroundColor: '#FFEDAC',
              color: '#462C00',
              textAlign: 'center',
              padding: 6,
              fontWeight: '700',
            }}
          >
            Test rides only · No real payments or SOS
          </Text>
        )}
      </View>
    </Preview.Provider>
  );
}

export default function App() {
  const scheme = useColorScheme();
  return (
    <SafeAreaProvider>
      <ThemeProvider scheme={scheme === 'dark' ? 'dark' : 'light'}>
        <AuthProvider>
          <Gate />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
