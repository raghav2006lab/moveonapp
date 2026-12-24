import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Button,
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
import { Place, CITIES } from '../places';
import { offsetPin } from '../mapPoint';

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
  const [width, size] = useState(1);
  const [busy, wait] = useState(false);
  function open(p: Place, level: number) {
    show('');
    set(p);
    rename(p.name);
    z(level);
  }
  async function gps() {
    wait(true);
    try {
      if (!(await allowLocation())) return;
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      open({ lat: coords.latitude, lng: coords.longitude, name: '' }, 16);
    } catch {
      Alert.alert('GPS unavailable', 'Try again outdoors or pick a point manually.');
    } finally {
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
  }, [point, zoom]);
  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Button title="Pick on map" onPress={() => open(value ?? { ...CITIES[0], name: '' }, value ? 13 : 5)} />
        <Button disabled={busy} title={busy ? 'Locating…' : 'Use GPS'} onPress={gps} />
      </View>
      <Modal
        visible={!!point}
        presentationStyle="pageSheet"
        animationType="slide"
        onRequestClose={() => set(null)}
      >
        {point && (
          <ScrollView keyboardShouldPersistTaps="handled"
            style={{ backgroundColor: t.surface }}
            contentContainerStyle={{ padding: 20, paddingVertical: 48, gap: 10 }}
          >
            <Text style={{ color: t.text, fontSize: 21, fontWeight: '700' }}>{label}</Text>
            <Text style={{ color: t.sub }}>
              Tap the map to move the pin. Zoom in for a precise meeting point.
            </Text>
            <Pressable
              disabled={!image || image === 'error'}
              onLayout={(e) => size(e.nativeEvent.layout.width)}
              style={{
                aspectRatio: 1,
                width: '100%',
                backgroundColor: '#d9efff',
                justifyContent: 'center',
                alignItems: 'center',
                overflow: 'hidden',
                borderRadius: 12,
              }}
              onPress={({ nativeEvent: e }) =>
                open(
                  {
                    ...offsetPin(
                      point.lat,
                      point.lng,
                      zoom,
                      e.locationX / width - 0.5,
                      e.locationY / width - 0.5,
                    ),
                    name: '',
                  },
                  zoom,
                )
              }
            >
              {image === 'error' ? (
                <Text>Map unavailable</Text>
              ) : image ? (
                <>
                  <Image
                    source={{ uri: image }}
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
            {image === 'error' && <Button title="Retry map" onPress={() => open(point, zoom)} />}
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
              placeholder="Enter public stop name (required)"
            />
            <Text style={{ color: t.sub }}>Choose a public stop. The label appears on the ride.</Text>
            <Button
              title="Confirm location"
              disabled={!name.trim() || !image || image === 'error'}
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
