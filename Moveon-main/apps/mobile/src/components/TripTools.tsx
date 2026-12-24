import React, { useState } from 'react';
import { Alert, AppState, Button, Linking, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api, ApiError } from '../api/client';
import { useTheme } from '../theme';

type Snapshot = {
  tracking: 'ACTIVE' | 'ENDED' | 'NOT_STARTED';
  vehicle?: { lat: number; lng: number; updatedAt: string; stale: boolean };
  eta?: { seconds: number };
};
type Message = { id: number; body: string; mine: boolean };
const report = (e: unknown) => Alert.alert('Request failed', e instanceof ApiError ? e.message : 'Please try again.');

export function TripTools({ id, boarded, driver = false, conversation }: { id: string; boarded: boolean; conversation?: string; driver?: boolean }) {
  const t = useTheme();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [chat, setChat] = useState(conversation ?? '');
  const read = React.useRef(0);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [sending, setSending] = useState(false);
  const [offline, setOffline] = useState(false);
  const retry = React.useRef({ text: '', clientId: '' });

  useFocusEffect(React.useCallback(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const [location, history] = await Promise.allSettled([
        driver || conversation ? Promise.resolve(undefined) : api<Snapshot>('/tracking/bookings/' + id),
        chat ? api<Message[]>('/chats/' + chat + '/messages') : Promise.resolve([] as Message[]),
      ]);
      if (!active) return;
      setSnapshot(location.status === 'fulfilled' ? location.value : undefined);
      setOffline(history.status === 'rejected');
      if (history.status === 'fulfilled') {
        setMessages(history.value);
        const latest = history.value[history.value.length-1]?.id;
        if (chat && latest && latest > read.current && AppState.currentState === 'active') {
          void api('/chats/'+chat+'/read',{method:'POST',body:{upTo:latest}})
            .then(()=>{ read.current=Math.max(latest,read.current); }).catch(()=>{});
        }
      }
      timer = setTimeout(refresh, 6000);
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [id, chat, driver, conversation]));

  async function sos() {
    setPending(true);
    try {
      await api('/safety/sos', { method: 'POST', body: { bookingId: id } });
      Alert.alert('SOS recorded', 'SMS delivery is unconfirmed. Contact emergency services directly for urgent help.');
    } catch { Alert.alert('SOS unconfirmed', 'Contact emergency services directly.'); }
    finally { setPending(false); }
  }

  async function send() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    if (retry.current.text !== text) retry.current = { text, clientId: Date.now() + '-' + Math.random().toString(36).slice(2) };
    try {
      const result = await api<{ id: number }>('/chats/' + chat + '/messages', { method: 'POST', body: retry.current });
      setMessages(old => old.some(m => m.id === result.id) ? old : [...old, { id: result.id, body: text, mine: true }]);
      setDraft('');
      retry.current = { text: '', clientId: '' };
    } catch (e) { report(e); }
    finally { setSending(false); }
  }

  const v = snapshot?.vehicle;
  return <View style={{ backgroundColor: t.surface, borderRadius: 16, padding: 16, gap: 10 }}>
    {!conversation && <>
    <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>Trip tools</Text>
    <Button color="#B91C1C" title={pending ? 'Sending…' : 'SOS · Alert MoveOn'} disabled={pending}
      onPress={() => Alert.alert('Send SOS?', 'Shares your booking with MoveOn. This does not call emergency services.', [
        { text: 'Cancel' }, { text: 'Send SOS', style: 'destructive', onPress: sos },
      ])} />
    {!driver && <>
    {!boarded && <Button title="Show pickup code" onPress={() => api<{ otp: string }>('/trips/' + id + '/otp')
      .then(r => Alert.alert('Pickup code · ' + r.otp, 'Share only when boarding the correct vehicle.')).catch(report)} />}
    <Text style={{ color: t.sub }}>{v ? (v.stale ? 'Last known position' : 'Vehicle update') + ' · ' + new Date(v.updatedAt).toLocaleTimeString()
      : !snapshot ? 'Location unavailable' : snapshot.tracking === 'ENDED' ? 'Tracking ended' : 'Waiting for driver location'}</Text>
    {v && <Button title="Open vehicle position in Maps" onPress={() => Linking.openURL('https://maps.google.com/?q=' + v.lat + ',' + v.lng).catch(report)} />}
    {snapshot?.eta && !v?.stale && <Text style={{ color: t.text }}>Estimated arrival in {Math.ceil(snapshot.eta.seconds / 60)} min</Text>}
    </>}
    </>}
    {!chat ? <Button title="Open ride chat" onPress={() => api<{ conversationId: string }>('/chats/bookings/' + id, { method: 'POST' })
      .then(r => setChat(r.conversationId)).catch(report)} /> : <>
      <Text style={{ color: t.sub }}>{offline ? 'Chat unavailable · retrying' : 'Recent messages'}</Text>
      {messages.map(m => <Text key={m.id} style={{ color: t.text, alignSelf: m.mine ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: 10, backgroundColor: t.bg, borderRadius: 12 }}>{m.body}</Text>)}
      <TextInput accessibilityLabel="Message" placeholder="Write a message" placeholderTextColor={t.sub} value={draft} editable={!sending}
        onChangeText={setDraft} maxLength={1000} style={{ color: t.text, padding: 12, borderColor: t.border, borderWidth: 1, borderRadius: 12 }} />
      <Button title="Send" disabled={sending || !draft.trim()} onPress={send} />
    </>}
  </View>;
}
