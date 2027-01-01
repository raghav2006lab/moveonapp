import React, { useState, useCallback } from 'react';
import { View, Text, Button, TextInput, Alert, Image, Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { useTheme } from '../theme';
import { rupees } from '../format';

type State = {
  testOnly?:boolean;
  amount: number;
  ended: boolean;
  boarded:boolean;
  paid: boolean;
  method: string;
  enabled: boolean;
  uri: string;
  qr: string;
  stop: string;
  proposal?: { version: string; stop: string; extra: number };
  reason: string;
  decision: string;
  fine: number | null;
  canReport: boolean;
};
export function TripPayment({
  id,
  driver = false,
  boarded,
  reload,
}: {
  id: string;
  driver?: boolean;
  boarded: boolean;
  reload: () => void;
}) {
  const t = useTheme();
  const [state, set] = useState<State>();
  const [note, write] = useState(''),
    [extra, price] = useState(''),
    [error, fail] = useState(''),
    [busy, lock] = useState(false);
  const path = '/payments/' + id + '/';
  const refresh = useCallback(async () => {
    try {
      const result = await api<State>(path + 'status', { method: 'POST', body: {} });
      set(result);
      fail('');
      if (result.paid || result.boarded!==boarded) reload();
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Refresh failed');
    }
  }, [path, reload,boarded]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      if ((!boarded && driver) || state?.paid) return;
      const timer = setInterval(refresh, 8000);
      return () => clearInterval(timer);
    }, [refresh, boarded, state?.paid,driver]),
  );
  async function send(action: string, body: object = {}) {
    lock(true);
    try {
      const result=await api<{due?:number;net?:number}>(action === 'cancel' || action === 'complete' ? '/bookings/' + id + '/' + action : path + action, {
        method: 'POST',
        body,
      });
      if(action==='cash') Alert.alert('Cash recorded','Outstanding commission · '+rupees(result.due??0)+' · Payout due · '+rupees(result.net??0));
      write('');
      price('');
      await refresh();
      reload();
    } catch (e) {
      Alert.alert('Could not update', e instanceof Error ? e.message : 'Try again');
    } finally {
      lock(false);
    }
  }
  const confirm = (title: string, action: string, body = {}) =>
    Alert.alert(title, 'Please confirm.', [
      { text: 'Back' },
      { text: 'Confirm', onPress: () => void send(action, body) },
    ]);
  const field = { padding: 10, color: t.text, backgroundColor: t.bg, borderRadius: 8 };
  if (!state) return <Button title={error || 'Loading fare…'} onPress={refresh} />;
  if(state.testOnly&&state.ended)return <View style={{gap:10,alignItems:'center'}}>
   <Text style={{color:t.text,fontSize:18,fontWeight:'800'}}>Test QR · {rupees(state.amount)}</Text>
   {!!state.qr&&<Image source={{uri:state.qr}} style={{width:210,height:210}}/>}
   <Text style={{color:t.sub}}>Trip finished. No money will be collected or settled.</Text></View>;
  const s = state,
    p = s.proposal;
  return (
    <View style={{ gap: 8, padding: 12, backgroundColor: t.surface, borderRadius: 14 }}>
      <Text style={{ color: t.text, fontWeight: '700' }}>
        {s.paid ? 'Paid' : s.ended ? 'Due now' : 'Fare'} · {rupees(s.amount)} {s.stop ? ' → ' + s.stop : ''}
      </Text>
      {!!error && <Text style={{ color: t.text }}>{error}</Text>}
      {!s.ended &&
        boarded &&
        (p ? (
          <>
            <Text style={{ color: t.text }}>
              Proposed stop · {p.stop} (+{rupees(p.extra)}) · total {rupees(s.amount + p.extra)}
            </Text>
            {driver ? (
              <Text style={{ color: t.sub }}>Waiting for passenger approval</Text>
            ) : (
              <>
                <Button
                  disabled={busy}
                  title="Accept updated fare"
                  onPress={() => send('accept', { version: p.version })}
                />
                <Button disabled={busy} title="Decline" onPress={() => send('reject', { version: p.version })} />
              </>
            )}
          </>
        ) : driver ? (
          <>
            <TextInput
              style={field}
              placeholderTextColor={t.sub}
              placeholder="Requested new destination"
              value={note}
              onChangeText={write}
            />
            <TextInput
              style={field}
              placeholderTextColor={t.sub}
              placeholder="Extra fare in ₹"
              keyboardType="decimal-pad"
              value={extra}
              onChangeText={price}
            />
            <Button
              title="Request passenger approval"
              disabled={busy || !note.trim() || !/^\d+(\.\d{1,2})?$/.test(extra)}
              onPress={() => send('offer', { stop: note, extra: Math.round(Number(extra) * 100) })}
            />
          </>
        ) : null)}
      {driver && boarded && !s.ended && (
        <Button
          disabled={busy}
          title="End ride for this passenger"
          onPress={() => confirm('Reached the destination? Unapproved charges will be discarded.', 'complete')}
        />
      )}
      {s.ended &&
        !s.paid &&
        (s.method === 'UPI' ? (
          <>
            {!!s.qr && <Image source={{ uri: s.qr }} style={{ width: 220, height: 220, alignSelf: 'center' }} />}
            {!driver && !!s.uri && (
              <Button
                title="Open UPI app"
                onPress={() => Linking.openURL(s.uri).catch(() => Alert.alert('Scan the QR with another device'))}
              />
            )}
            <Text style={{ color: t.text }}>Awaiting bank confirmation. If debited, do not pay again.</Text>
          </>
        ) : driver ? (
          <Button
            disabled={busy}
            title="Cash received"
            onPress={() =>
              confirm(
                'Received ' + rupees(s.amount) + ' in cash? Commission adjusts against future earnings.',
                'cash',
                { amount: s.amount },
              )
            }
          />
        ) : (
          <>
            <Text style={{ color: t.text }}>Pay cash to your driver. They confirm receipt here.</Text>
            {s.enabled && (
              <Button
                disabled={busy}
                title="Choose UPI and generate QR"
                onPress={() => confirm('Use UPI? Cash confirmation will be locked.', 'upi')}
              />
            )}
          </>
        ))}
      {s.reason ? (
        <Text style={{ color: t.sub }}>
          {s.reason} · {s.fine === null ? 'Under review' : rupees(s.fine) + ' · ' + s.decision}
        </Text>
      ) : (
        s.canReport && (
          <>
            <TextInput
              style={field}
              placeholderTextColor={t.sub}
              placeholder="Report details (after 10 min wait or cancellation)"
              value={note}
              onChangeText={write}
            />
            <Button
              disabled={busy || note.trim().length < 5}
              title={driver ? 'Report passenger no-show' : 'Report driver absence or cancellation'}
              onPress={() => send('report', { note })}
            />
          </>
        )
      )}
      {driver && !boarded && (
        <Button
          disabled={busy}
          title="Cancel passenger booking"
          onPress={() =>
            confirm('Cancel booking? Unannounced cancellations may incur ₹20–30 after review.', 'cancel')
          }
        />
      )}
      <Button
        title="Refresh status"
        onPress={() => {
          void refresh();
          reload();
        }}
      />
    </View>
  );
}
