import React from 'react';
import { ActivityIndicator, View, useColorScheme } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { RootNavigator } from './src/navigation/RootNavigator';
import { ThemeProvider, palette } from './src/theme';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import { LoginScreen } from './src/screens/LoginScreen';

/** Demo mode (no server address) skips sign in. Otherwise the app opens only for a signed-in person. */
function Gate() {
  const { status, configured } = useAuth();
  if (!configured) return <NavigationContainer><RootNavigator /></NavigationContainer>;
  if (status === 'loading')
    return <View style={{ flex: 1, backgroundColor: palette.midnightNavy, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>;
  if (status === 'signedOut') return <LoginScreen />;
  return <NavigationContainer><RootNavigator /></NavigationContainer>;
}

export default function App() {
  const scheme = useColorScheme();
  return (
    <SafeAreaProvider>
      <ThemeProvider scheme={scheme === 'dark' ? 'dark' : 'light'}>
        <AuthProvider>
          <Gate />
        </AuthProvider>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
