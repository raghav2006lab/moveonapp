import React from 'react';
import { Image, View, Text, Pressable, StyleSheet } from 'react-native';
import { categoryMeta, palette, useTheme } from '../theme';
import type { Ride } from '../api/listings';
import { formatDeparture, rupees } from '../format';

/** A search result. It only shows what the server returned: no invented ratings or availability. */
export function RideCard({ ride, onPress }: { ride: Ride; onPress?: () => void }) {
  const t = useTheme();
  const m = categoryMeta[ride.category];
  const seats = `${ride.availableSeats} seat${ride.availableSeats === 1 ? '' : 's'} left`;
  const who = ride.verified ? '\u2714 Verified' : 'Not verified';
  const rating = ride.rating === null ? 'New' : `\u2605 ${ride.rating.toFixed(1)}`;
  return (
    <Pressable
      onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${m.label}. ${ride.origin} to ${ride.destination}. ${formatDeparture(ride.departsAt)}. ${seats}. ${rupees(ride.pricePerSeat)} per seat. ${who}.`}
      style={({ pressed }) => [s.card, { backgroundColor: t.surface, borderColor: m.color, opacity: pressed ? 0.92 : 1 }]}
    >
      {!!ride.vehiclePhoto && <Image accessibilityLabel="Approved vehicle photo" source={{uri:ride.vehiclePhoto}} style={{height:145,width:'100%',borderRadius:12}}/>}
      {!!ride.transport && <Text style={{color:t.text,fontWeight:'700'}}>{ride.transport}</Text>}
      <View style={s.top}>
        <Text style={{ color: t.text, fontSize: 16, fontWeight: '700', flex: 1 }}>{ride.origin} {'\u2192'} {ride.destination}</Text>
        <Text style={{ color: t.dark?t.primary:m.color, fontWeight: '700' }}>{m.label}</Text>
      </View>
      {!!(ride.boarding||ride.alighting)&&<Text style={{color:t.primary}}>Via scheduled stop · Original departure time</Text>}
      <Text style={{ color: t.text }}>{formatDeparture(ride.departsAt)}</Text>
      <Text style={{ color: t.sub }}>{seats}{ride.allowsFullVehicle ? ' · Full vehicle available' : ''}</Text>
      {ride.pickupDistanceKm!=null && ride.dropDistanceKm!=null && <Text style={{ color: t.sub }}>Starts {ride.pickupDistanceKm} km from your pickup · ends {ride.dropDistanceKm} km from your drop</Text>}
      <View style={s.bottom}>
        <Text style={{ color: ride.verified ? t.success : t.sub }}>{who} · {rating}</Text>
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '800' }}>{rupees(ride.pricePerSeat)}<Text style={{ fontSize: 12, fontWeight: '400', color: t.sub }}> / seat</Text></Text>
      </View>
      {ride.isDemo ? <Text style={{ color: t.sub, fontSize: 12 }}>Demo data, not a real ride</Text> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1.5, borderRadius: 18, padding: 14, gap: 4 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bottom: { flexDirection: 'row', flexWrap:'wrap', gap:6, justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
});
