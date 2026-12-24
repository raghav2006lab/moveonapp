import {Button} from '../components/Controls';
import React, { useState } from 'react';
import {  Text, TextInput, View, Image, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as Picker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { api } from '../api/client';
import { useTheme } from '../theme';
import { Action } from './RouteActions';

type Person = { full_name: string | null; email: string | null; phone: string };
export function PersonalInfo({ ready }: { ready: (ok: boolean) => void }) {
  const t = useTheme();
  const [person, set] = useState<Person>();
  const [name, n] = useState(''),
    [email, e] = useState(''),
    [editing, edit] = useState(false);
  const style = { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: t.border, color: t.text };
  function apply(p: Person) {
    set(p);
    n(p.full_name || '');
    e(p.email || '');
    const ok = !!p.full_name?.trim() && !!p.email && !!p.phone;
    ready(ok);
    edit(!ok);
  }
  useFocusEffect(
    React.useCallback(() => {
      let live = true;
      ready(false);
      api<Person>('/profile')
        .then((p) => {
          if (live) apply(p);
        })
        .catch(() => {
          if (live) set(undefined);
        });
      return () => {
        live = false;
      };
    }, []),
  );
  if (!person)
    return <Action label="Load personal information" run={async () => apply(await api<Person>('/profile'))} />;
  return (
    <View style={{ backgroundColor: t.surface, borderRadius: 16, padding: 14, gap: 8 }}>
      <Text style={{ color: t.text, fontWeight: '700' }}>Personal information · {person.phone}</Text>
      {editing ? (
        <>
          <TextInput
            style={style}
            value={name}
            onChangeText={n}
            maxLength={80}
            placeholder="Full name"
            placeholderTextColor={t.sub}
          />
          <TextInput
            style={style}
            value={email}
            onChangeText={e}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="Email address"
            placeholderTextColor={t.sub}
          />
          <Action
            label="Save details"
            run={async () =>
              apply(
                await api<Person>('/profile', {
                  method: 'PATCH',
                  body: { fullName: name.trim(), email: email.trim() },
                }),
              )
            }
          />
        </>
      ) : (
        <>
          <Text style={{ color: t.text }}>
            {name} · {email}
          </Text>
          <Button
            title="Edit details"
            onPress={() => {
              ready(false);
              edit(true);
            }}
          />
        </>
      )}
    </View>
  );
}

type Car = {
  id: string;
  label: string;
  type: string;
  commercial: boolean;
  seats: number;
  status: string;
  photo: boolean;
};
const path = '/profile/vehicles';
export function Vehicles({
  cat,
  select,
  selected,
}: {
  cat: string;
  select: (id: string,capacity:number) => void;
  selected: string;
}) {
  const t = useTheme();
  const [cars, list] = useState<Car[]>([]);
  const [reg, number] = useState(''),
    [seats, count] = useState(''),
    [type, kind] = useState('CAR');
  const [adding, add] = useState(false);
  const [preview, photo] = useState<{ uri: string; id: string }>();
  const bike = cat === 'BIKE_POOL',
    taxi = cat === 'TAXI';
  const style = { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: t.border, color: t.text };
  async function refresh() {
    list(await api<Car[]>(path));
  }
  useFocusEffect(
    React.useCallback(() => {
      refresh().catch(() => Alert.alert('Reload your vehicles'));
    }, []),
  );
  async function upload(id: string, uri: string) {
    const body = { vehicleId: id };
    const r = await api<{ key: string; fields: Record<string, string>; uploadUrl: string }>(path + '/photo', {
      method: 'POST',
      body,
    });
    const form = new FormData();
    for (const [k, v] of Object.entries(r.fields)) form.append(k, v);
    form.append('file', { uri, type: 'image/jpeg', name: 'vehicle.jpg' } as any);
    const res = await fetch(r.uploadUrl, { method: 'POST', body: form });
    if (!res.ok) throw Error('Photo upload failed. Try a smaller image.');
    await api(path + '/photo', { method: 'POST', body: { ...body, key: r.key } });
    photo(undefined);
    await refresh();
  }
  return (
    <View style={{ gap: 8, padding: 12, backgroundColor: t.surface, borderRadius: 14 }}>
      <Text style={{ color: t.text, fontWeight: '700' }}>Vehicle and photo</Text>
      {cars
        .filter((c) => c.commercial === taxi && (c.type === 'BIKE') === bike)
        .map((c) => (
          <View key={c.id} style={{ gap: 6 }}>
            <Text style={{ color: t.text }}>
              {c.label} · {c.type} · {c.seats} seats · {c.status}
            </Text>
            {c.status !== 'VERIFIED' && (
              <Text style={{ color: t.sub }}>Vehicle approval required before publishing.</Text>
            )}
            {c.photo ? (
              <Text style={{ color: t.sub }}>Photo submitted</Text>
            ) : (
              <Action
                label="Choose vehicle photo"
                run={async () => {
                  const r = await Picker.launchImageLibraryAsync({ quality: 0.9 });
                  if (r.canceled) return;
                  const a = r.assets[0];
                  const file = await manipulateAsync(a.uri, [{ resize: { width: Math.min(1280, a.width) } }], {
                    compress: 0.8,
                    format: SaveFormat.JPEG,
                  });
                  photo({ uri: file.uri, id: c.id });
                }}
              />
            )}
            {preview?.id === c.id && (
              <>
                <Image
                  source={{ uri: preview.uri }}
                  style={{ height: 150, width: '100%' }}
                  resizeMode="contain"
                />
                <Action label="Submit photo privately" run={() => upload(c.id, preview.uri)} />
              </>
            )}
            {c.status === 'VERIFIED' && c.photo && (
              <Button
                title={selected === c.id ? '✓ Selected' : 'Use this vehicle'}
                onPress={() => select(c.id,c.seats-1)}
              />
            )}
          </View>
        ))}
      <Button title={adding ? 'Cancel' : 'Add a vehicle'} onPress={() => add(!adding)} />
      {adding && (
        <>
          {!bike && (
            <View style={{ flexDirection: 'row' }}>
              {['CAR', 'SUV', 'VAN'].map((k) => (
                <Button key={k} title={(type === k ? '✓ ' : '') + k} onPress={() => kind(k)} />
              ))}
            </View>
          )}
          <Text style={{ color: t.sub }}>
            {taxi ? 'Commercial' : 'Private'} {bike ? 'bike · 2 seats' : type}
          </Text>
          <TextInput
            value={reg}
            style={style}
            autoCapitalize="characters"
            onChangeText={number}
            placeholder="Registration number"
            placeholderTextColor={t.sub}
          />
          {!bike && (
            <TextInput
              value={seats}
              onChangeText={count}
              style={style}
              keyboardType="number-pad"
              placeholder="Seats including driver"
              placeholderTextColor={t.sub}
            />
          )}
          <Action
            label="Save vehicle"
            run={async () => {
              await api(path, {
                method: 'POST',
                body: {
                  vehicleType: bike ? 'BIKE' : type,
                  registrationNumber: reg,
                  seats: bike ? 2 : Number(seats),
                  isCommercial: taxi,
                },
              });
              number('');
              count('');
              add(false);
              await refresh();
            }}
          />
        </>
      )}
      <Action label="Refresh vehicles" run={refresh} />
    </View>
  );
}
