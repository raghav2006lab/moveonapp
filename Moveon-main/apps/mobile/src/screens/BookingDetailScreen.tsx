import { RouteActions } from '../components/RouteActions';
import { TripTools } from '../components/TripTools';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { palette, categoryMeta, useTheme } from '../theme';
import { ApiError } from '../api/client';
import { BookingDetail, bookingDetail, cancelBooking, retryPayment } from '../api/bookings';
import { FeeBreakdown } from '../components/FeeBreakdown';
import { paymentLauncher } from '../payments';
import { bookingLabel, paymentLabel, tripLabel } from '../statusLabels';
import { formatDeparture, rupees } from '../format';
import type { RootStackParamList } from '../navigation/types';

const POLL_MS = 3000;
const POLL_MAX = 40; // about two minutes

function Row({ label, value, color }: { label: string; value: string; color?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={{ color: t.sub }}>{label}</Text>
      <Text style={{ color: color ?? t.text, fontWeight: '700' }}>{value}</Text>
    </View>
  );
}

export function BookingDetailScreen({ route }: NativeStackScreenProps<RootStackParamList, 'BookingDetail'>) {
  const t = useTheme();
  const { bookingId, orderId, payable } = route.params;
  const [b, setB] = useState<BookingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [polls, setPolls] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const started = useRef(false);

  const load = useCallback(async () => {
    try { setB(await bookingDetail(bookingId)); setError(null); } catch (e) { setError(e instanceof ApiError ? e.message : 'Could not load this booking.'); }
  }, [bookingId]);

  const pay = useCallback(async (order: string, amountPaise: number) => {
    const outcome = await paymentLauncher.pay({ bookingId, orderId: order, amountPaise });
    if (outcome === 'SUBMITTED') { setNote('Payment sent. Waiting for the server to confirm it\u2026'); setPolls(0); setWaiting(true); }
    else if (outcome === 'CANCELLED') setNote('Payment cancelled. Your seat is held for a short time.');
    else if (outcome === 'FAILED') setNote('The payment did not go through. You can try again.');
    else setNote('Payments are not connected yet, so this booking cannot be paid. Your seat is held for a short time.');
  }, [bookingId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => { // a fresh booking opens straight into payment, once
    if (started.current || !orderId || payable === undefined) return;
    started.current = true;
    setBusy(true); void pay(orderId, payable).finally(() => setBusy(false));
  }, [orderId, payable, pay]);

  useEffect(() => { // wait for the server's own confirmation
    if (!waiting) return;
    if (b && (b.paymentStatus === 'SUCCESS' || b.bookingStatus !== 'REQUESTED')) { setWaiting(false); setNote(null); return; }
    if (polls >= POLL_MAX) { setWaiting(false); setNote('Still waiting for confirmation. Check your booking before trying again.'); return; }
    const id = setTimeout(() => { setPolls((p) => p + 1); void load(); }, POLL_MS);
    return () => clearTimeout(id);
  }, [waiting, polls, b, load]);

  if (!b) return <View style={{ flex: 1, backgroundColor: t.bg, padding: 24 }}>{error ? <Text style={{ color: palette.errorCoral }}>{error}</Text> : <ActivityIndicator color={palette.deepIndigo} />}</View>;

  const m = categoryMeta[b.category];
  const unpaid = b.bookingStatus === 'REQUESTED' && (b.paymentStatus === 'PENDING' || b.paymentStatus === 'FAILED');
  const cancellable = (b.bookingStatus === 'REQUESTED' || b.bookingStatus === 'CONFIRMED') && !b.boarded;
  const headline = b.bookingStatus === 'COMPLETED' ? 'Journey completed'
    : b.bookingStatus === 'CANCELLED' ? 'Booking cancelled'
    : b.bookingStatus === 'CONFIRMED' ? 'Booked and paid'
    : unpaid ? 'Waiting for payment' : bookingLabel(b.bookingStatus);

  const payNow = async () => {
    setBusy(true); setError(null);
    try { const r = await retryPayment(bookingId); await pay(r.orderId, b.payablePaise); await load(); } catch (e) { setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'); } finally { setBusy(false); }
  };
  const cancel = () => Alert.alert('Cancel this booking?', b.paymentStatus === 'SUCCESS' ? 'You will get a full refund to your original payment method.' : 'Your held seat will be released.', [
    { text: 'Keep booking', style: 'cancel' },
    { text: 'Cancel booking', style: 'destructive', onPress: async () => {
      setBusy(true); setError(null);
      try { const r = await cancelBooking(bookingId); setNote(r.refundId ? 'Cancelled. Your refund has started.' : 'Cancelled.'); await load(); } catch (e) { setError(e instanceof ApiError ? e.message : 'Could not cancel. Please try again.'); } finally { setBusy(false); }
    } },
  ]);

  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
      <RouteActions ride={b} seats={b.seats} />
      <View style={{ gap: 4 }}>
        <Text style={{ color: m.color, fontWeight: '700' }}>{m.label}</Text>
        <Text style={{ color: t.text, fontSize: 22, fontWeight: '800' }}>{b.origin} {'\u2192'} {b.destination}</Text>
        <Text style={{ color: t.text }}>{formatDeparture(b.departsAt)}</Text>
        <Text style={{ color: t.sub }}>{b.ownerName} {'\u00b7'} {b.seats} seat{b.seats === 1 ? '' : 's'}{b.seatLabels.length ? ` (${b.seatLabels.join(', ')})` : ''}</Text>
      </View>

      <View style={{ backgroundColor: t.surface, borderColor: t.border, borderWidth: 1, borderRadius: 16, padding: 16, gap: 8 }}>
        <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: '800' }}>{headline}</Text>
        <Row label="Booking" value={bookingLabel(b.bookingStatus)} />
        <Row label="Payment" value={paymentLabel(b.paymentStatus)} color={b.paymentStatus === 'FAILED' ? palette.errorCoral : undefined} />
        <Row label="Journey" value={tripLabel(b.tripStatus)} />
        {b.bookingStatus === 'CONFIRMED' ? <Text style={{ color: t.sub, fontSize: 12 }}>Being paid does not mean the journey is done. It is completed after the driver ends the trip.</Text> : null}
      </View>

      {b.bookingStatus === "CONFIRMED" && <TripTools key={bookingId} id={bookingId} boarded={b.boarded} />}
      <FeeBreakdown title="Amount" rows={[
        { label: 'Ticket', amountPaise: b.basePaise },
        ...(b.cashbackPaise > 0 ? [{ label: 'Cashback used', amountPaise: b.cashbackPaise, negative: true }] : []),
        { label: 'You pay', amountPaise: b.payablePaise, bold: true },
      ]} />

      {b.refund ? <Text style={{ color: t.text }}>Refund of {rupees(b.refund.amountPaise)}: {b.refund.status === 'REFUNDED' ? 'completed' : 'processing'}</Text> : null}
      {note ? <Text accessibilityLiveRegion="polite" style={{ color: t.text }}>{note}</Text> : null}
      {error ? <Text accessibilityLiveRegion="polite" style={{ color: palette.errorCoral }}>{error}</Text> : null}
      {waiting ? <ActivityIndicator color={palette.deepIndigo} /> : null}

      {unpaid ? (
        <Pressable onPress={payNow} disabled={busy || waiting} accessibilityRole="button"
          style={({ pressed }) => ({ backgroundColor: palette.deepIndigo, borderRadius: 16, height: 52, alignItems: 'center', justifyContent: 'center', opacity: busy || waiting ? 0.5 : pressed ? 0.9 : 1 })}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{b.paymentStatus === 'FAILED' ? 'Try payment again' : `Pay ${rupees(b.payablePaise)}`}</Text>}
        </Pressable>
      ) : null}

      {cancellable ? (
        <Pressable onPress={cancel} disabled={busy || waiting} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.border, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: t.text, fontWeight: '700' }}>Cancel booking</Text>
        </Pressable>
      ) : null}
      {b.boarded && b.bookingStatus === 'CONFIRMED' ? <Text style={{ color: t.sub, fontSize: 12 }}>The journey has started. To raise a problem, contact support.</Text> : null}
    </ScrollView>
  );
}
