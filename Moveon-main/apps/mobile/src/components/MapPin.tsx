import Feather from '@expo/vector-icons/Feather';
import { Button } from '../components/Controls';
import React, { useState } from 'react';
import {
  View,
  Text,
  KeyboardAvoidingView, ScrollView,
  Platform,
  Pressable,
  Modal,
  Alert,
  Linking,
  TextInput,
} from 'react-native';
import * as Location from 'expo-location';
import { api } from '../api/client';
import { useTheme } from '../theme';
import { Place } from '../places';
import { WebView } from 'react-native-webview';
import { API_URL } from '../config';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
  const inset = useSafeAreaInsets();
  const [version, bump] = useState(0);
  const [point, set] = useState<Place | null>(null),
    [name, rename] = useState(''),
    [busy, wait] = useState(false);
  const [source, load] = useState<{ html: string; baseUrl: string }>(),
    [error, fail] = useState(false);
  const [alternatives,choices]=useState<string[]>([]);
  const [looking, lookup] = useState(false);
  const seq = React.useRef(0);
  function close() {
    seq.current++;
    choices([]);set(null);
    load(undefined);
    wait(false);
    lookup(false);
  }
  function select(p: Place) {
    const id = ++seq.current;
    choices([]);set(p);
    rename(p.name);
    lookup(!p.name);
    if (p.name) return;
    api<{ address: string;alternatives?:string[] }>('/map/reverse', { method: 'POST', body: { lat: p.lat, lng: p.lng } })
      .then((r) => {
        if (seq.current === id){rename(r.address);choices([r.address,...(r.alternatives||[])].filter(Boolean));}
      })
      .catch(() => {})
      .finally(() => {
        if (seq.current === id) lookup(false);
      });
  }
  function open(p: Place, zoom: number) {
    fail(false);
    bump((v) => v + 1);
    load({ html: mapHtml(p.lat, p.lng, zoom), baseUrl: API_URL + '/map/' });
    if (zoom > 4) select(p);
    else {
      set(p);
      rename('');
    }
  }
  async function gps() {
    wait(true);
    const id = ++seq.current;
    lookup(false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!(await allowLocation())) return;
      const { coords } = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise<never>((_, rej) => {
          timer = setTimeout(() => rej(Error()), 15000);
        }),
      ]);
      if (id === seq.current) open({ lat: coords.latitude, lng: coords.longitude, name: '' }, 17);
    } catch {
      if (id === seq.current) Alert.alert('GPS unavailable', 'Choose a point manually or retry outdoors.');
    } finally {
      clearTimeout(timer);
      wait(false);
    }
  }
  const locate = (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={gps}
      style={{ paddingVertical: 14, flexDirection: 'row', gap: 6 }}
    >
      <Feather name="crosshair" size={17} color={t.primary} />
      <Text style={{ color: t.primary, fontWeight: '600' }}>
        {busy ? 'Locating…' : 'Use current location'}
      </Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
      <Pressable
        disabled={busy}
        accessibilityRole="button"
        onPress={() => open(value ?? { lat: 22.5, lng: 79, name: '' }, value ? 15 : 4)}
        style={{ paddingVertical: 14 }}
      >
        <Text style={{ color: t.primary, fontWeight: '600' }}>Pick on map</Text>
      </Pressable>
      {locate}
      <Modal visible={!!point} onRequestClose={close} animationType="slide">
        {point && source && (
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={{
              flex: 1,
              backgroundColor: t.surface,
              paddingTop: inset.top + 6,
              paddingBottom: inset.bottom + 10,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 16,
              }}
            >
              <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>{label}</Text>
              <Pressable onPress={close} style={{ padding: 14 }}>
                <Text style={{ color: t.primary }}>Cancel</Text>
              </Pressable>
            </View>
            <WebView
              key={version}
              source={source}
              style={{ flex: 1 }}
              scrollEnabled={false}
              originWhitelist={['*']}
              onShouldStartLoadWithRequest={(r) => r.url === 'about:blank' || r.url === source.baseUrl}
              onError={() => fail(true)}
              onMessage={(e) => {
                try {
                  const p = JSON.parse(e.nativeEvent.data);
                  if (p.error) return fail(true);
                  if (
                    Number.isFinite(p.lat) &&
                    Number.isFinite(p.lng) &&
                    Math.abs(p.lat) <= 85.05 &&
                    Math.abs(p.lng) <= 180
                  )
                    select({ ...p, name: '' });
                } catch {
                  fail(true);
                }
              }}
            />
            <View style={{ paddingHorizontal: 16, gap: 6 }}>
              {error && (
                <Button
                  title="Map unavailable · Retry"
                  onPress={() => {
                    open({ ...point, name }, 15);
                  }}
                />
              )}
              {locate}
              <Text style={{ color: t.sub }}>
                {looking
                  ? 'Finding address…'
                  : 'Drag or pinch to explore. Tap to place the pin or drag it. Confirm a public stop.'}
              </Text>
              {alternatives.length>1 && <View>
                <Text style={{color:t.sub}}>Nearby names · keeps your pin in place</Text>
                <ScrollView horizontal keyboardShouldPersistTaps="handled" style={{maxHeight:48}}>
                  {alternatives.map(option=><Pressable key={option} onPress={()=>rename(option)} style={{padding:12,marginRight:6,backgroundColor:option===name?t.soft:t.bg,borderRadius:18}}>
                    <Text style={{color:t.primary}}>{option}</Text></Pressable>)}
                </ScrollView>
              </View>}
              <TextInput
                value={name}
                onChangeText={(v) => {
                  seq.current++;
                  lookup(false);
                  rename(v);
                }}
                style={{
                  borderColor: t.border,
                  borderWidth: 1,
                  borderRadius: 12,
                  padding: 12,
                  color: t.text,
                }}
                maxLength={80}
                placeholderTextColor={t.sub}
                placeholder="Enter the stop if no address is found"
              />
              <Button
                title="Confirm location"
                disabled={!name.trim() || busy || looking}
                onPress={() => {
                  onChange({ ...point, name: name.trim() });
                  close();
                }}
              />
            </View>
          </KeyboardAvoidingView>
        )}
      </Modal>
    </View>
  );
}

function mapHtml(lat: number, lng: number, zoom: number) {
  return `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
 <link rel="stylesheet" href="leaflet.css"><style>html,body,#map{margin:0;height:100%}.pin{background:#e11d48;border:3px solid white;border-radius:50%;box-shadow:0 1px 6px #333}</style>
 <div id="map"></div><script>function send(p){window.ReactNativeWebView.postMessage(JSON.stringify(p))}</script>
 <script src="leaflet.js" onerror="send({error:true})"></script><script>
 const start=[${lat},${lng}];
 const map=L.map('map',{minZoom:2,maxZoom:19,worldCopyJump:true}).setView(start,${zoom});
 L.tileLayer('tiles/{z}/{x}/{y}',{maxZoom:19,attribution:'© Mapbox © OpenStreetMap'}).on('tileerror',()=>send({error:true})).addTo(map);
 const marker=L.marker(start,{draggable:true,icon:L.divIcon({className:'pin',iconSize:[18,18],iconAnchor:[12,12]})});
 if(${zoom}>4)marker.addTo(map);
 function place(p){marker.setLatLng(p).addTo(map);send(p.wrap());map.panTo(p)}
 marker.on('dragend',()=>place(marker.getLatLng()));
 map.on('click',e=>place(e.latlng));
 </script>`;
}
