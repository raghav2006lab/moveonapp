import Feather from '@expo/vector-icons/Feather';
import { Button } from '../components/Controls';
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Image,
  Pressable,
  Modal,
  ScrollView,
  Alert,
  Linking,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import * as Location from 'expo-location';
import { api } from '../api/client';
import { useTheme } from '../theme';
import { Place } from '../places';
import { pinForTap } from '../mapPoint';

export async function allowLocation() {
  const p = await Location.requestForegroundPermissionsAsync();
  if (!p.granted || !(await Location.hasServicesEnabledAsync())) {
    Alert.alert(
      'Location required',
      'Enable location services and allow MoveOn access while using the app. Passengers can also pick a point manually.',
      [{ text: 'Cancel' }, { text: 'Settings', onPress: () => void Linking.openSettings() }],
    );
    return false;
  }
  return true;
}

export function MapPin({
  value,
  onChange,
  label,
}: {
  value: Place | null;
  onChange: (p: Place) => void;
  label: string;
}) {
  const t = useTheme();
  const [point, set] = useState<Place | null>(null);
  const [zoom, z] = useState(12);
  const [image, show] = useState('');
  const [name, rename] = useState('');
  const [retry, bump] = useState(0);
  const [width, size] = useState(1);
  const [busy, wait] = useState(false);
  function open(p: Place, level: number) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 85 || Math.abs(p.lng) > 180) {
      Alert.alert('Location unavailable', 'Choose a point on the map or search by city.');
      return;
    }
    show('');
    set(p);
    rename(p.name);
    z(level);
  }
  async function gps() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    wait(true);
    try {
      if (!(await allowLocation())) return;
      const { coords } = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Error('GPS timeout')), 15000);
        }),
      ]);
      const point = { lat: coords.latitude, lng: coords.longitude, name: '' };
      open(point, 16);
    } catch {
      Alert.alert('GPS unavailable', 'Try again outdoors or pick a point manually.');
    } finally {
      clearTimeout(timer);
      wait(false);
    }
  }
  useEffect(() => {
    if (!point) return;
    let live = true;
    const timer = setTimeout(() => {
      api<{ image: string }>('/map', { method: 'POST', body: { lat: point.lat, lng: point.lng, zoom } })
        .then((r) => {
          if (live) show(r.image);
        })
        .catch(() => {
          if (live) show('error');
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [point, zoom, retry]);
  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
        }}
      >
        <Pressable
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={'Pick ' + label + ' on map'}
          onPress={() => open(value ?? { lat: 22.5, lng: 79, name: '' }, value ? 13 : 3)}
          style={{ minHeight: 44, alignItems: 'center', flexDirection: 'row', gap: 6 }}
        >
          <Feather name="map" size={16} color={t.primary} />
          <Text style={{ color: t.primary, fontWeight: '600' }}>Pick on map</Text>
        </Pressable>
        {label.startsWith('Pickup') && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={gps}
            style={{ minHeight: 44, alignItems: 'center', flexDirection: 'row', gap: 6 }}
          >
            <Feather name="crosshair" size={16} color={t.primary} />
            <Text style={{ color: t.primary, fontWeight: '600' }}>
              {busy ? 'Locating…' : 'Use my location'}
            </Text>
          </Pressable>
        )}
      </View>
      <Modal
        visible={!!point}
        presentationStyle="pageSheet"
        animationType="slide"
        onRequestClose={() => set(null)}
      >
        {point && (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={{ backgroundColor: t.surface }}
            contentContainerStyle={{ padding: 20, paddingVertical: 48, gap: 10 }}
          >
            <Text style={{ color: t.text, fontSize: 21, fontWeight: '700' }}>{label}</Text>
            <Text style={{ color: t.sub }}>
              Tap the map to move the pin. Zoom in for a precise meeting point.
            </Text>
            <Pressable
              accessibilityLabel="Move map pin"
              disabled={!image || image === 'error' || width <= 1}
              onLayout={(e) => size(e.nativeEvent.layout.width)}
              style={{
                aspectRatio: 1,
                width: '100%',
                backgroundColor: '#d9efff',
                justifyContent: 'center',
                alignItems: 'center',
                overflow: 'hidden',
                borderRadius: 0,
              }}
              onPress={({ nativeEvent }) => {
                const next = pinForTap(point, zoom, width, nativeEvent);
                if (!next) return Alert.alert('Tap inside the map to choose a stop.');
                open({ ...next, name: '' }, zoom);
              }}
            >
              {image === 'error' ? (
                <Text>Map unavailable</Text>
              ) : image ? (
                <>
                  <Image
                    source={{ uri: image }}
                    onError={() => show('error')}
                    style={{ width: '100%', height: '100%' }}
                  />
                  <View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      backgroundColor: '#e11d48',
                      width: 18,
                      height: 18,
                      borderRadius: 9,
                      borderWidth: 3,
                      borderColor: 'white',
                    }}
                  />
                </>
              ) : (
                <ActivityIndicator />
              )}
            </Pressable>
            {image === 'error' && (
              <Button
                title="Retry map"
                onPress={() => {
                  show('');
                  bump((v) => v + 1);
                }}
              />
            )}
            <View style={{ flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' }}>
              <Button
                title="− Zoom out"
                disabled={zoom <= 3}
                onPress={() => {
                  show('');
                  z(zoom - 1);
                }}
              />
              <Button
                title="+ Zoom in"
                disabled={zoom >= 18}
                onPress={() => {
                  show('');
                  z(zoom + 1);
                }}
              />
            </View>
            <Text style={{ color: t.sub }}>
              {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
            </Text>
            <TextInput
              style={{ color: t.text, borderColor: t.border, borderWidth: 1, borderRadius: 12, padding: 14 }}
              placeholderTextColor={t.sub}
              value={name}
              onChangeText={rename}
              maxLength={80}
              placeholder="Name this stop, e.g. Gate 2"
            />
            <Text style={{ color: t.sub }}>
              Enter a public meeting point to confirm. The name appears on the ride.
            </Text>
            <Button
              title="Confirm location"
              disabled={
                !name.trim() ||
                !image ||
                image === 'error' ||
                !Number.isFinite(point.lat) ||
                !Number.isFinite(point.lng)
              }
              onPress={() => {
                onChange({ ...point, name: name.trim() });
                set(null);
              }}
            />
            <Button title="Cancel" onPress={() => set(null)} />
          </ScrollView>
        )}
      </Modal>
    </View>
  );
}
