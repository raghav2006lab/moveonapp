import { Button, Choice } from '../components/Controls';
import React, { useState } from 'react';
import { Text, TextInput, View, Image, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as Picker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { api } from '../api/client';
import { Preview,useTheme } from '../theme';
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
    return (
      <Action label="Load personal information" run={async () => apply(await api<Person>('/profile'))} />
    );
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
  make: string;
  model: string;
  colour: string;
  body_style: string;
  licence: string;
  portrait: boolean;
};
function Details({ car, refresh }: { car: Car; refresh: () => Promise<void> }) {
  const t = useTheme();
  const [values, set] = useState([car.make || '', car.model || '', car.colour || '']);
  const [style, choose] = useState(
    car.body_style ||
      ({ MINI_TRUCK:'Mini-truck', BIKE: 'Bike', AUTO: 'Auto', VAN: 'Van', SUV: 'SUV', MINIBUS: 'Minibus' } as Record<string, string>)[
        car.type
      ] ||
      '',
  );
  const [editing, edit] = useState(!car.make);
  if (!editing)
    return <Button title={values.join(' · ') + ' · ' + style + ' · Edit'} onPress={() => edit(true)} />;
  return (
    <View style={{ gap: 8 }}>
      {car.type === 'CAR' && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          {['Sedan', 'Hatchback', 'Other'].map((k) => (
            <Choice key={k} text={k} on={style === k} press={() => choose(k)} />
          ))}
        </View>
      )}
      {['Make (e.g. Tata)', 'Model (e.g. Nexon)', 'Colour'].map((hint, i) => (
        <TextInput
          key={hint}
          value={values[i]}
          maxLength={48}
          placeholder={hint}
          placeholderTextColor={t.sub}
          style={{ color: t.text, borderColor: t.border, borderWidth: 1, borderRadius: 12, padding: 12 }}
          onChangeText={(v) => set((old) => old.map((x, j) => (i === j ? v : x)))}
        />
      ))}
      <Action
        label="Save vehicle details"
        run={async () => {
          await api(path + '/details', {
            method: 'POST',
            body: { vehicleId: car.id, make: values[0], model: values[1], colour: values[2], style },
          });
          await refresh();
          edit(false);
        }}
      />
    </View>
  );
}
const path = '/profile/vehicles';
export function Vehicles({
  cat,
  select,
  selected,
}: {
  cat: string;
  select?: (id: string, capacity: number) => void;
  selected?: string;
}) {
  const t = useTheme();
  
  const [cars, list] = useState<Car[]>([]);
  const [reg, number] = useState(''),
    [seats, count] = useState(''),
    [type, kind] = useState('CAR');
  const [adding, add] = useState(false);
  const [expiry, expire] = useState('');
  const [preview, photo] = useState<{ uri: string; id: string; kind: string }>();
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
  async function upload(id: string, uri: string, kind: string) {
    const body = { vehicleId: id, kind, expiry };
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
      <Text style={{ color: t.text, fontWeight: '700' }}>Driver and vehicle verification</Text>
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
            <Details car={c} refresh={refresh} />
            {c.licence !== 'VERIFIED' && c.licence !== 'PENDING' && (
              <TextInput
                style={style}
                placeholderTextColor={t.sub}
                placeholder="Licence expiry YYYY-MM-DD"
                value={expiry}
                onChangeText={expire}
              />
            )}
            {['DRIVER_PHOTO', 'LICENCE', 'VEHICLE_PHOTO'].map((kind) => (
              <View key={kind}>
                {(
                  kind === 'DRIVER_PHOTO'
                    ? c.portrait
                    : kind === 'LICENCE'
                      ? ['VERIFIED', 'PENDING'].includes(c.licence)
                      : c.photo
                ) ? (
                  <Text style={{ color: t.sub }}>
                    {kind === 'LICENCE'
                      ? 'Licence · ' + c.licence
                      : kind === 'DRIVER_PHOTO'
                        ? 'Driver photo submitted'
                        : 'Vehicle photo submitted'}
                  </Text>
                ) : (
                  <Action
                    label={
                      kind === 'LICENCE'
                        ? 'Choose driving licence'
                        : kind === 'DRIVER_PHOTO'
                          ? 'Take a driver selfie'
                          : 'Choose vehicle photo'
                    }
                    run={async () => {
                      if(kind==='DRIVER_PHOTO' && !(await Picker.requestCameraPermissionsAsync()).granted)
                        throw Error('Allow camera access to take a selfie.');
                      const r = kind==='DRIVER_PHOTO'
                        ? await Picker.launchCameraAsync({cameraType:Picker.CameraType.front,quality:0.9})
                        : await Picker.launchImageLibraryAsync({ quality: 0.9 });
                      if (r.canceled) return;
                      const a = r.assets[0];
                      const file = await manipulateAsync(
                        a.uri,
                        [{ resize: { width: Math.min(1280, a.width) } }],
                        {
                          compress: 0.8,
                          format: SaveFormat.JPEG,
                        },
                      );
                      photo({ uri: file.uri, id: c.id, kind });
                    }}
                  />
                )}
              </View>
            ))}
            {<ReviewPapers vehicleId={c.id} role={taxi?'TAXI_DRIVER':bike?'BIKE_PUBLISHER':'CARPOOL_PUBLISHER'}/>}
            {preview?.id === c.id && (
              <>
                <Image
                  source={{ uri: preview.uri }}
                  style={{ height: 150, width: '100%' }}
                  resizeMode="contain"
                />
                <Action
                  label={'Submit ' + preview.kind.replace('_', ' ').toLowerCase() + ' privately'}
                  run={() => upload(c.id, preview.uri, preview.kind)}
                />
              </>
            )}
            {select && c.status === 'VERIFIED' && c.photo && c.make && c.portrait && c.licence === 'VERIFIED' && (
              <Button
                title={selected === c.id ? '✓ Selected' : 'Use this vehicle'}
                onPress={() => select(c.id, c.seats - 1)}
              />
            )}
          </View>
        ))}
      <Button title={adding ? 'Cancel' : 'Add a vehicle'} onPress={() => add(!adding)} />
      {adding && (
        <>
          {!bike && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {['CAR', 'SUV', 'VAN', ...(taxi ? ['AUTO','MINI_TRUCK'] : [])].map((k) => (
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

type Paper={doc_type:string;vehicle_id:string|null;status:string;reject_reason?:string};
function ReviewPapers({vehicleId,role}:{vehicleId:string;role:string}){
 const t=useTheme();
 const [docs,set]=useState<Paper[]>();
 const [expiry,date]=useState('');
 const [status,update]=useState('');
 const path='/verification/';
 async function refresh(){
   const r=await api<{documents:Paper[];roles:{role:string;status:string}[]}>(path+'status');
   set(r.documents);
   update(r.roles.find(x=>x.role===role)?.status||'Not requested');
 }
 async function submit(docType:string){
   const expiresOn=['INSURANCE','PERMIT'].includes(docType)?expiry:undefined;
   if(expiresOn!==undefined&&(!/^\d{4}-\d{2}-\d{2}$/.test(expiry)||!Number.isFinite(Date.parse(expiry))||
      new Date(expiry).toISOString().slice(0,10)!==expiry||expiry<=new Date().toISOString().slice(0,10)))
      throw Error('Enter the future expiry date for this document first.');
   const pick=await Picker.launchImageLibraryAsync({quality:1});
   if(pick.canceled)return;
   const a=pick.assets[0];
   const file=await manipulateAsync(a.uri,[{resize:{width:Math.min(2000,a.width)}}],{compress:0.9,format:SaveFormat.JPEG});
   const r=await api<{fields:Record<string,string>;storageKey:string;uploadUrl:string}>(path+'documents/presign',{method:'POST',body:{docType,contentType:'image/jpeg'}});
   const form=new FormData();
   for(const [k,v] of Object.entries(r.fields))form.append(k,v);
   form.append('file',{uri:file.uri,type:'image/jpeg',name:'document.jpg'} as any);
   const res=await fetch(r.uploadUrl,{method:'POST',body:form});
   if(!res.ok)throw Error('Upload failed. Please try a smaller image.');
   await api(path+'documents',{method:'POST',body:{storageKey:r.storageKey,docType,vehicleId:docType==='ID'?undefined:vehicleId,expiresOn}});
   date('');await refresh();
 }
 return <View style={{gap:8}}>
  <Action label={docs?'Refresh driver review':'Driver documents & approval'} run={refresh}/>
  {docs&&<>
   <Text style={{color:t.text}}>Publisher status · {status}</Text>
   <Text style={{color:t.sub}}>Enter the expiry before uploading insurance or a permit. Selecting an image sends it for private review.</Text>
   <TextInput value={expiry} onChangeText={date} placeholder="Expiry YYYY-MM-DD" placeholderTextColor={t.sub} style={{color:t.text,padding:12,borderWidth:1,borderColor:t.border,borderRadius:12}}/>
   {['ID','RC','INSURANCE',...(role==='TAXI_DRIVER'?['PERMIT']:[])].map(kind=>{
     const d=docs.find(x=>x.doc_type===kind&&x.vehicle_id===(kind==='ID'?null:vehicleId));
     return <View key={kind}>
      {d&&<Text style={{color:t.text}}>{kind} · {d.status} {d.reject_reason}</Text>}
      {!['VERIFIED','PENDING'].includes(d?.status||'')&&<Action label={'Upload '+kind} run={()=>submit(kind)}/>}
     </View>
   })}
   {status!=='VERIFIED'&&<Action label="Request publisher approval" run={async()=>{await api(path+'roles',{method:'POST',body:{role}});await refresh()}}/>}
  </>}
 </View>
}
