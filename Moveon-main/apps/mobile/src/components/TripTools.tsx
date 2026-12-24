import {Button} from '../components/Controls';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import React, { useState } from 'react';
import { Alert,  Linking, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api, ApiError } from '../api/client';
import { Preview, useTheme } from '../theme';

type Snapshot = {
  tracking: 'ACTIVE' | 'ENDED' | 'NOT_STARTED';
  vehicle?: { lat: number; lng: number; updatedAt: string; stale: boolean };
  eta?: { seconds: number };
};
export function TripTools({ id, boarded, driver = false }: { id: string; boarded: boolean; driver?: boolean }) {
  const t = useTheme(); const preview=React.useContext(Preview);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const nav=useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [pending, setPending] = useState(false);
  useFocusEffect(React.useCallback(() => {
    if(driver)return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const location=await api<Snapshot>('/tracking/bookings/'+id).catch(()=>undefined);
      if (!active) return;
      setSnapshot(location);
      timer = setTimeout(refresh, 6000);
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [id, driver]));

  async function sos() {
    setPending(true);
    try {
      await api('/safety/sos', { method: 'POST', body: { bookingId: id } });
      Alert.alert('SOS recorded', 'SMS delivery is unconfirmed. Contact emergency services directly for urgent help.');
    } catch { Alert.alert('SOS unconfirmed', 'Contact emergency services directly.'); }
    finally { setPending(false); }
  }

  const v = snapshot?.vehicle;
  return <View style={{ backgroundColor: t.surface, borderRadius: 16, padding: 16, gap: 10 }}>

    <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>Trip tools</Text>
    {!driver && <Button title="Message driver" onPress={()=>nav.navigate('Chat',{bookingId:id})}/>}
    {preview?<Text style={{color:t.sub}}>SOS is disabled in this test build.</Text>:<Button color="#B91C1C"  title={pending ? 'Sending…' : 'SOS · Alert MoveOn'} disabled={pending}
      onPress={() => Alert.alert('Send SOS?', 'Shares your booking with MoveOn. This does not call emergency services.', [
        { text: 'Cancel' }, { text: 'Send SOS', style: 'destructive', onPress: sos },
      ])} />}
    {!driver && <>
    {!boarded && <Button title="Show pickup code" onPress={() => api<{ otp: string }>('/trips/' + id + '/otp')
      .then(r => Alert.alert('Pickup code · ' + r.otp, 'Share only when boarding the correct vehicle.')).catch(e=>Alert.alert('Pickup code unavailable',e instanceof ApiError?e.message:'Try again.'))} />}
    <Text style={{ color: t.sub }}>{v ? (v.stale ? 'Last known position' : 'Vehicle update') + ' · ' + new Date(v.updatedAt).toLocaleTimeString()
      : !snapshot ? 'Location unavailable' : snapshot.tracking === 'ENDED' ? 'Tracking ended' : 'Waiting for driver location'}</Text>
    {v && <Button title="Open vehicle position in Maps" onPress={() => Linking.openURL('https://maps.google.com/?q=' + v.lat + ',' + v.lng).catch(e=>Alert.alert('Maps unavailable',e instanceof ApiError?e.message:'Try again.'))} />}
    {snapshot?.eta && !v?.stale && <Text style={{ color: t.text }}>Estimated arrival in {Math.ceil(snapshot.eta.seconds / 60)} min</Text>}
    </>}
  </View>;
}
