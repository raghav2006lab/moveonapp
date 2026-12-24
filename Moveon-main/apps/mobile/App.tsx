import { InboxProvider } from './src/components/RideInbox';
import React from 'react';
import { ActivityIndicator, Text, View, useColorScheme } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { RootNavigator } from './src/navigation/RootNavigator';
import { ThemeProvider, palette } from './src/theme';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import { api } from './src/api/client';
import { LoginScreen } from './src/screens/LoginScreen';

/** Demo mode (no server address) skips sign in. Otherwise the app opens only for a signed-in person. */
function Gate() {
  const { status, configured } = useAuth();
  const [testing, setTesting] = React.useState(false);
  React.useEffect(() => {
    if (!configured) return;
    let active = true;
    api<{mode?:string}>('/health').then(r => {
      if (active) setTesting(r.mode === 'ride-preview');
    }).catch(() => {});
    return () => { active = false; };
  }, [configured, status]);
  if (!configured) return <NavigationContainer><RootNavigator /></NavigationContainer>;
  if (status === 'loading')
    return <View style={{ flex: 1, backgroundColor: palette.midnightNavy, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>;
  if (status === 'signedOut') return <LoginScreen />;
  return <View style={{flex:1}}>
    <InboxProvider><NavigationContainer><RootNavigator /></NavigationContainer></InboxProvider>
    {testing && <Text accessibilityRole="alert" style={{backgroundColor:'#FFEDAC',color:'#462C00',textAlign:'center',padding:6,fontWeight:'700'}}>
      Test rides only · No real payments or SOS
    </Text>}
  </View>;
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
