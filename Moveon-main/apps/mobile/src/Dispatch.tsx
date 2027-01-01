import {Money} from './components/Money';
import {Motor} from './DriverStyle';
import React, { useState, useEffect, useRef } from 'react';
import { compareRides } from './rideChoices';
import {
  Text,
  View,
  ScrollView,
  Image,
  Alert,
  Pressable,
  ActivityIndicator,
  TextInput,
  AppState,
  Vibration,
  Linking,
} from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import * as Location from 'expo-location';
import { api } from './api/client';
import { useAuth } from './auth/AuthContext';
import { Choice, Button } from './components/Controls';
import { StopRow } from './components/JourneySearch';
import { DeparturePicker } from './components/DeparturePicker';
import { RoutePreview } from './components/RoutePreview';
import { LiveDriverMap } from './LiveDriverMap';
import type { Profile } from './DriverHome';
import type { Place } from './places';
import { useTheme } from './theme';
import { rupees, formatDeparture } from './format';

type Point = { lat: number; lng: number };
type Trip = {
  messages?: { driver: boolean; text: string; at: number }[];
  id: string;
  kind: string;
  vehicle: string;
  from: Place;
  to: Place;
  at: number;
  eta: number;
  amount: number;
  canCall?:boolean;
  canRaise?:boolean;
  bid?:{id:string;amount:number;until:number};
  parcel: string;
  phase: string;
  pin?: string;
  position?: Point;
  driver?: Profile;
  ended?: number;
};
type Offer = Pick<Trip, 'id' | 'vehicle' | 'at' | 'kind' | 'amount'> & { km: number; distance: number; canBid?:boolean; pending?:boolean };
type Snapshot = { online: boolean; position?: Point; trip: Trip | null; offers: Offer[]; history: Trip[] };
const titles: Record<string, string> = {
  ride: 'Instant ride',
  intercity: 'Intercity courier',
  local: 'Local parcel',
  waiting: 'Finding a driver',
  accepted: 'Driver assigned',
  riding: 'On the way',
  completed: 'Completed',
  expired: 'Expired',
  cancelled: 'Cancelled',
};
const vehicles: Record<string, string[]> = {
  ride: ['Bike', 'Auto', 'Cab'],
  local: ['Bike', 'Auto', 'Mini-truck'],
  intercity: ['Cab', 'Mini-truck'],
};
const driverTabs = ['Drive', 'Earnings', 'Account'] as const;
const icons = ['navigation', 'bar-chart-2', 'user'] as const;
const post = <T,>(body: object) => api<T>('/dispatch', { method: 'POST', body });
async function gps() {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) throw Error('Enable location access in Settings to go online.');
  const { coords } = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
    new Promise<never>((_, reject) => setTimeout(() => reject(Error('GPS timed out. Try outdoors.')), 15000)),
  ]);
  return { lat: coords.latitude, lng: coords.longitude };
}
export function Dispatch({
  profile,
  edit,
  parcelMode = false,
}: {
  profile?: Profile;
  edit?: () => void;
  parcelMode?: boolean;
}) {
  const t = useTheme(),
    driver = !!profile,
    role = driver ? 'driver' : 'passenger';
  const { status, promptLogin, signOut } = useAuth();
  const [data, set] = useState<Snapshot>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const [tab, change] = useState(0),
    [kind, choose] = useState(parcelMode ? 'local' : 'ride'),
    [vehicle, pick] = useState(parcelMode ? 'Bike' : '');
  const [searched, show] = useState(false);
  const [from, origin] = useState<Place | null>(null),
    [to, dest] = useState<Place | null>(null),
    [parcel, describe] = useState(''),
    [pin, code] = useState('');
  const [pickupCity, setPickupCity] = useState(''),
    [dropCity, setDropCity] = useState('');
  const [at, schedule] = useState(() => new Date(Date.now() + 3600000)),
    [qr, display] = useState<{ id: string; uri: string }>(),
    [history, expand] = useState(false);
  const options = searched && from && to ? compareRides(from, to) : [];
  const trip = data?.trip,
    online = data?.online;
  const seq = useRef(0),
    lock = useRef(false),
    live = useRef(true),
    lastOffer = useRef(''),
    lastTrip = useRef<Trip | null>(null),
    running = useRef(false);
  const [message, typeMessage] = useState('');
  const [note, tell] = useState('');
  const recentPlaces = Array.from(
    new Map(
      (data?.history || [])
        .flatMap((x) => [x.from, x.to])
        .filter(Boolean)
        .map((p) => [p.lat + ',' + p.lng, p]),
    ).values(),
  ).slice(0, 6);
  const signed = status === 'signedIn';
  const button = (title: string, run: () => void, disabled = false) => (
    <Button title={title} disabled={disabled || busy} onPress={run} />
  );
  const title = { color: t.text, fontSize: 21, fontWeight: '800' as const },
    body = { color: t.text, fontSize: 16, lineHeight: 23 },
    hint = { color: t.sub, fontSize: 14, lineHeight: 21 };
  const card = {
    backgroundColor: t.surface,
    padding: 16,
    borderRadius: 20,
    borderColor: t.border,
    borderWidth: 1,
    gap: 12,
  };
  const input = {
    color: t.text,
    fontSize: 16,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.surface,
  };
  const row = {
    flexDirection: 'row' as const,
    gap: 8,
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
  };
  function apply(s: Snapshot) {
    if (!live.current) return;
    if (driver && s.offers[0] && lastOffer.current !== s.offers[0].id) Vibration.vibrate(280);
    lastOffer.current = s.offers[0]?.id || '';
    if (lastTrip.current && !s.trip) {
      const old = s.history.find((x) => x.id === lastTrip.current?.id);
      if (old) {
        typeMessage('');
        tell(titles[old.phase]);
        expand(true);
        if (old.phase === 'completed') void showQR(old.id);
      }
    }
    if (s.trip) {
      tell('');
      display(undefined);
    }
    lastTrip.current = s.trip;
    set(s);
  }
  async function showQR(id: string) {
    try {
      const r = await post<{ qr: string }>({ role, action: 'qr', id });
      if (live.current) display({ id, uri: r.qr });
    } catch (e) {
      fail((e as Error).message);
    }
  }
  async function refresh() {
    if (!signed || running.current || lock.current || AppState.currentState === 'background') return;
    const n = seq.current;
    running.current = true;
    try {
      const s = await post<Snapshot>({ role, action: 'status' });
      if (n === seq.current) apply(s);
    } catch (e) {
      if (live.current && n === seq.current) fail((e as Error).message);
    } finally {
      running.current = false;
    }
  }
  async function act(action: string, fields: object = {}) {
    if (!signed) return promptLogin(true);
    if (lock.current) return;
    lock.current = true;
    wait(true);
    fail('');
    seq.current++;
    try {
      const position = action === 'location' ? await gps() : undefined;
      if (!live.current) return;
      const s = await post<Snapshot>({ role, action, id: trip?.id, ...fields, position });
      apply(s);
      if (action === 'request' && !parcelMode) {
        pick('');
        show(false);
      }
      if (action === 'message') typeMessage('');
      else code('');
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock.current = false;
      if (live.current) wait(false);
    }
  }
  useEffect(() => {
    live.current = true;
    if (!signed) {
      set(undefined);
      display(undefined);
      lastTrip.current = null;
    }
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      live.current = false;
      seq.current++;
      clearInterval(timer);
    };
  }, [signed, driver]);
  useEffect(() => {
    if (!driver || (!online && !trip)) return;
    let active = true,
      pending = false;
    const tick = async () => {
      if (!active || lock.current || pending || AppState.currentState !== 'active') return;
      pending = true;
      try {
        const p = await gps();
        if (active && !lock.current) await post({ action: 'heartbeat', role, position: p });
      } catch (e) {
        if (active) fail((e as Error).message);
      } finally {
        pending = false;
      }
    };
    const timer = setInterval(tick, 18000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [online, driver, trip?.id]);
  const past = data?.history || [],
    done = past.filter((x) => x.phase === 'completed');
  const total = done.reduce((n, x) => n + x.amount, 0);
  const summary = (x: Trip) => (
    <View key={x.id} style={card}>
      <Text style={{ ...hint, color: t.primary, fontWeight: '700' }}>
        {titles[x.kind]} · {titles[x.phase]}
      </Text>
      <Text style={body}>
        {x.from.name} → {x.to.name}
      </Text>
      <Text style={hint}>
        {formatDeparture(new Date(x.ended || x.at).toISOString())} · {x.vehicle}
      </Text>
      {!driver && x.phase==='completed' && x.kind==='ride' && <Money trip={x.id}/>}
      {x.phase === 'completed' && button('Test QR · ' + rupees(x.amount), () => void showQR(x.id))}
    </View>
  );
  const qrTrip = past.find((x) => x.id === qr?.id);
  const common = (
    <>
      {!!error && (
        <View style={card}>
          <Text accessibilityRole="alert" style={{ color: t.danger }}>
            {error}
          </Text>
          {button('Refresh', () => {
            fail('');
            void refresh();
          })}
        </View>
      )}
      {signed && !data && !error && <ActivityIndicator color={t.primary} />}
      {busy && <ActivityIndicator color={t.primary} />}
      {!!note && <Text style={title}>{note}</Text>}
      {qrTrip && qr && (
        <View style={[card, { alignItems: 'center' }]}>
          <Text style={title}>Sandbox QR · {rupees(qrTrip.amount)}</Text>
          <Image
            accessibilityLabel="Non-payable test QR"
            style={{ height: 220, width: 220 }}
            source={{ uri: qr.uri }}
          />
          <Text style={hint}>Test only. No payment or settlement.</Text>
          {button('Close preview', () => display(undefined))}
        </View>
      )}
    </>
  );
  const scheduled = trip && trip.phase === 'waiting' && trip.at > Date.now() + 600000;
  const target = trip?.phase === 'riding' ? trip.to : trip?.from;
  const active = trip && (
    <View style={card}>
      <Text style={{ color: t.primary, fontWeight: '800' }}>
        {titles[trip.kind]} · {trip.vehicle}
      </Text>
      <Text accessibilityLiveRegion="polite" style={title}>
        {scheduled ? 'Scheduled' : titles[trip.phase]}
      </Text>
      {!driver && trip.position && <LiveDriverMap position={trip.position} target={target} />}
      <Text style={body}>Pickup · {trip.from.name}</Text>
      <Text style={body}>Drop · {trip.to.name}</Text>
      {!!trip.parcel && <Text style={body}>Parcel · {trip.parcel}</Text>}
      <Text style={hint}>
        {formatDeparture(new Date(trip.at).toISOString())} · Estimated arrival{' '}
        {formatDeparture(new Date(trip.eta).toISOString())}
      </Text>
      <Text style={body}>{rupees(trip.amount)} · Test fare</Text>
      {trip.phase === 'waiting' && (
        <Text style={hint}>
          {scheduled
            ? 'Matching starts 10 minutes before pickup.'
            : 'Searching within 15 km. Unmatched requests expire 15 minutes after pickup time.'}
        </Text>
      )}
      {!driver && trip.bid && <View style={{gap:8}}>
        <Text style={title}>Driver offers {rupees(trip.bid.amount)}</Text>
        <Text style={hint}>Accept to confirm this ride at the new fare. Offer valid for one minute.</Text>
        {button('Accept '+rupees(trip.bid.amount),()=>void act('agree',{bidId:trip.bid?.id}))}
        {button('Keep searching',()=>void act('reject',{bidId:trip.bid?.id}))}
      </View>}
      {!driver && !trip.bid && trip.canRaise && button('Increase fare to '+rupees(trip.amount+1000),()=>void act('raise',{current:trip.amount,amount:trip.amount+1000}))}
      {!driver && trip.driver && (
        <Text style={body}>
          {trip.driver.name} · {trip.driver.colour} {trip.driver.model} · {trip.driver.plate}
        </Text>
      )}
      {trip.canCall && button(driver?'Call passenger privately':'Call driver privately',async()=>{
        try{await post({role,action:'call',id:trip.id});Alert.alert('Answer the incoming call','MoveOn will connect you without sharing either phone number.');void refresh()}
        catch(e){fail((e as Error).message)}
      })}
      {!driver && trip.pin && (
        <>
          <Text selectable style={title}>
            Pickup PIN · {trip.pin}
          </Text>
          <Text style={hint}>Share only at pickup after checking the driver.</Text>
        </>
      )}
      {driver &&
        target &&
        button(
          'Navigate to ' + (trip.phase === 'riding' ? 'drop' : 'pickup'),
          () =>
            void Linking.openURL(
              'https://www.google.com/maps/dir/?api=1&destination=' + target.lat + ',' + target.lng,
            ).catch(() => fail('Maps unavailable')),
        )}
      {driver && trip.phase === 'accepted' && (
        <>
          <TextInput
            accessibilityLabel="Pickup PIN"
            placeholderTextColor={t.sub}
            style={input}
            keyboardType="number-pad"
            value={pin}
            onChangeText={code}
            maxLength={4}
            placeholder="4-digit pickup PIN"
          />
          {button('Verify & start', () => void act('start', { pin }), !/^\d{4}$/.test(pin))}
        </>
      )}
      {driver &&
        trip.phase === 'riding' &&
        button('Complete & show test QR', () =>
          Alert.alert('At the destination?', 'Finish this test trip without payment.', [
            { text: 'Back' },
            { text: 'Complete', onPress: () => void act('finish') },
          ]),
        )}
      {!!trip.driver && (
        <View style={{ gap: 9 }}>
          <Text style={{ ...body, fontWeight: '700' }}>Trip chat</Text>
          {trip.messages?.map((msg) => (
            <View
              key={msg.at}
              style={{
                alignSelf: msg.driver === driver ? 'flex-end' : 'flex-start',
                backgroundColor: msg.driver === driver ? t.primary : t.soft,
                padding: 12,
                borderRadius: 15,
                maxWidth: '90%',
              }}
            >
              <Text style={{ color: msg.driver === driver ? 'white' : t.text }}>{msg.text}</Text>
            </View>
          ))}
          <TextInput
            placeholder="Message about pickup or drop"
            placeholderTextColor={t.sub}
            style={input}
            maxLength={300}
            value={message}
            onChangeText={typeMessage}
          />
          {button('Send', () => void act('message', { text: message }), !message.trim())}
        </View>
      )}
      {trip.phase !== 'riding' &&
        button('Cancel request', () =>
          Alert.alert('Cancel request?', 'No fee will be charged.', [
            { text: 'Keep' },
            { text: 'Cancel request', onPress: () => void act('cancel') },
          ]),
        )}
    </View>
  );
  const list = (
    <>
      {button(history ? 'Hide history' : 'Trip & parcel history', () => expand(!history))}
      {history &&
        (past.length ? (
          past.slice(0, 30).map(summary)
        ) : (
          <Text style={hint}>Your finished and cancelled requests will appear here.</Text>
        ))}
    </>
  );
  if (driver && profile)
    return (
      <View style={{ flex: 1 }}>
        <ScrollView
          key={tab}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, gap: 15, paddingBottom: 36 }}
        >
          <Text style={{ color: t.primary, fontWeight: '800', letterSpacing: 1 }}>MOVEON DRIVER · TEST</Text>
          {common}
          {tab === 0 ? (
            <>
              <View style={[row, { justifyContent: 'space-between' }]}>
                <Text style={title}>{trip ? 'Active trip' : online ? '● Online' : 'Offline'}</Text>
                <Text style={hint}>
                  {profile.vehicle} · {profile.city}
                </Text>
              </View>
              <LiveDriverMap position={data?.position} target={target} />
              {!data?.position && (
                <Text style={hint}>Map starts in Chandigarh. Go online to centre on GPS.</Text>
              )}
              {!trip &&
                button(
                  online ? 'Go offline' : 'Go online',
                  () => void act(online ? 'offline' : 'location'),
                  !data,
                )}
              {active}
              {!trip && (
                <Text style={hint}>
                  {online
                    ? 'Keep Drive open for nearby requests. Availability expires after 90 seconds without GPS updates.'
                    : 'Go online to share your location and receive requests.'}
                </Text>
              )}
              {!trip &&
                data?.offers.map((o) => (
                  <View key={o.id} style={card}>
                    <Text style={title}>
                      {titles[o.kind]} · {rupees(o.amount)}
                    </Text>
                    <Text style={body}>
                      {o.km} km to pickup · {o.distance} km trip
                    </Text>
                    <Text style={hint}>{formatDeparture(new Date(o.at).toISOString())}</Text>
                    {button('Accept '+rupees(o.amount), () => void act('accept', { id: o.id,current:o.amount }))}
                    {o.canBid && button('Offer '+rupees(o.amount+1000),()=>void act('bid',{id:o.id,current:o.amount,amount:o.amount+1000}))}
                    {o.pending && <Text style={hint}>Waiting for passenger approval</Text>}
                    {button('Decline', () => void act('decline', { id: o.id }))}
                  </View>
                ))}
              {!trip && list}
            </>
          ) : tab === 1 ? (
            <>
              <Text style={title}>Earnings preview</Text>
              <Money/>
              <View style={card}>
                <Text style={{ ...title, fontSize: 32 }}>{rupees(total)}</Text>
                <Text style={hint}>{done.length} completed · Preview fares</Text>
                {Object.keys(vehicles).map((k) => (
                  <Text key={k} style={body}>
                    {titles[k]} · {rupees(done.filter((x) => x.kind === k).reduce((n, x) => n + x.amount, 0))}
                  </Text>
                ))}
              </View>
              {done.length ? (
                done.slice(0, 30).map(summary)
              ) : (
                <Text style={hint}>Complete a trip to see its test fare here.</Text>
              )}
            </>
          ) : (
            <>
              <Text style={title}>Account</Text>
              <View style={card}>
                <Text style={title}>{profile.name}</Text>
                <Text style={body}>
                  {profile.city} · {profile.vehicle}
                </Text>
                <Text style={body}>
                  {profile.colour} {profile.model} · {profile.plate}
                </Text>
                <Text style={hint}>Vehicle and documents approved for dispatch.</Text>
              </View>
              {button('Edit profile', () => edit?.(), !!trip || online)}
              {(trip || online) && <Text style={hint}>Finish your trip and go offline to edit.</Text>}
              {button('Sign out', () => void signOut())}
            </>
          )}
        </ScrollView>
        <View
          style={{
            flexDirection: 'row',
            paddingVertical: 12,
            borderTopWidth: 1,
            borderColor: t.border,
            backgroundColor: t.surface,
          }}
        >
          {driverTabs.map((label, i) => (
            <Pressable
              key={label}
              onPress={() => {
                display(undefined);
                change(i);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: i === tab }}
              style={{ flex: 1, gap: 5, alignItems: 'center' }}
            >
              <Feather size={23} name={icons[i]} color={i === tab ? t.primary : t.sub} />
              <Text style={{ color: i === tab ? t.primary : t.sub, fontWeight: '700' }}>
                {label}
                {i === 0 && !!data?.offers.length ? ' •' : ''}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  return (
    <View style={{ gap: 14 }}>
      {common}
      {active}
      {!trip && (
        <View style={card}>
          {parcelMode && (
            <View style={row}>
              {['local', 'intercity'].map((k) => (
                <Choice
                  key={k}
                  text={titles[k]}
                  on={kind === k}
                  press={() => {
                    choose(k);
                    pick(vehicles[k][0]);
                    origin(null);
                    dest(null);
                  }}
                />
              ))}
            </View>
          )}
          <Text style={title}>{titles[kind]}</Text>
          {parcelMode && (
            <Text style={hint}>
              {kind === 'local'
                ? 'Choose points within the same city.'
                : 'Choose pickup and drop points in different cities.'}
            </Text>
          )}
          <StopRow
            recent={recentPlaces}
            label={kind === 'intercity' ? 'Pickup city or address' : 'Pickup'}
            value={from}
            set={(p) => {
              origin(p);
              if (!parcelMode) {
                pick('');
                show(false);
              }
            }}
          />
          <StopRow
            recent={recentPlaces}
            label={kind === 'intercity' ? 'Destination city or address' : 'Drop-off'}
            value={to}
            set={(p) => {
              dest(p);
              if (!parcelMode) {
                pick('');
                show(false);
              }
            }}
          />
          {!parcelMode && (
            <Pressable
              accessibilityLabel="Swap pickup and drop-off"
              onPress={() => {
                origin(to);
                dest(from);
                if (!parcelMode) {
                  pick('');
                  show(false);
                } else if (kind === 'intercity') {
                  setPickupCity(dropCity);
                  setDropCity(pickupCity);
                }
              }}
              style={{
                position: 'absolute',
                right: 12,
                top: 109,
                padding: 13,
                borderRadius: 24,
                backgroundColor: t.soft,
              }}
            >
              <Feather name="repeat" color={t.primary} size={19} />
            </Pressable>
          )}
          {from && to && <RoutePreview points={[from, to]} />}
          {!parcelMode && !searched && button('Search', () => show(true), !from || !to)}
          {!parcelMode && searched && (
            <>
              <Text style={hint}>
                {options.length
                  ? 'Estimated time to drop-off including pickup. Test fares only.'
                  : 'Choose stops between 100 m and 3,000 km apart.'}
              </Text>
              {options.map((o) => (
                <Pressable
                  key={o.vehicle}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: vehicle === o.vehicle }}
                  onPress={() => pick(o.vehicle)}
                  style={{
                    ...row,
                    padding: 16,
                    borderWidth: 2,
                    borderRadius: 16,
                    borderColor: vehicle === o.vehicle ? t.primary : t.border,
                  }}
                >
                  <Motor index={['Bike','Cab','Auto'].indexOf(o.vehicle)}/>
                  <View style={{ flex: 1 }}>
                    <Text style={{ ...body, fontWeight: '700' }}>
                      {o.vehicle} · {o.seats} {o.seats === 1 ? 'seat' : 'seats'}
                    </Text>
                    <Text style={hint}>Arrive in about {o.minutes} min</Text>
                  </View>
                  <Text style={{ ...title, color: t.primary }}>₹{o.fare}</Text>
                </Pressable>
              ))}
            </>
          )}
          {parcelMode && (
            <View style={{gap:8}}>
              {vehicles[kind].map((v) => (
                <Pressable key={v} accessibilityRole="radio" accessibilityState={{checked:vehicle===v}} onPress={()=>pick(v)}
                  style={{...row,borderWidth:2,borderColor:vehicle===v?t.primary:t.border,padding:10,borderRadius:16}}>
                  <Feather name={v==='Mini-truck'?'truck':'package'} size={28} color={t.primary}/>
                  <View style={{flex:1}}><Text style={body}>{v}</Text>
                    <Text style={hint}>{v==='Bike'?'Documents and small packages':v==='Auto'?'Medium parcels':v==='Cab'?'Intercity luggage':'Large boxes and bulky items'}</Text></View>
                  <Feather name={vehicle===v?'check-circle':'circle'} size={21} color={t.primary}/>
                </Pressable>
              ))}
            </View>
          )}
          {parcelMode && (
            <TextInput
              style={input}
              placeholderTextColor={t.sub}
              placeholder={kind === 'local' ? 'City for both stops' : 'Pickup city'}
              accessibilityLabel="Pickup city"
              value={pickupCity}
              maxLength={48}
              onChangeText={setPickupCity}
            />
          )}
          {kind === 'intercity' && (
            <TextInput
              style={input}
              placeholderTextColor={t.sub}
              placeholder="Delivery city"
              accessibilityLabel="Delivery city"
              value={dropCity}
              maxLength={48}
              onChangeText={setDropCity}
            />
          )}
          {parcelMode && (
            <TextInput
              style={input}
              value={parcel}
              onChangeText={describe}
              placeholderTextColor={t.sub}
              maxLength={140}
              placeholder="Contents, weight and size"
              accessibilityLabel="Parcel details"
            />
          )}
          {kind === 'intercity' && <DeparturePicker value={at} onChange={schedule} />}
          <Text style={hint}>Test dispatch only. No actual delivery or payment.</Text>
          {(parcelMode || options.length > 0) &&
            button(
              !vehicle
                ? 'Select option'
                : !signed
                  ? 'Sign in to request'
                  : kind === 'ride'
                    ? 'Find a driver'
                    : kind === 'local'
                      ? 'Find a courier'
                      : 'Schedule courier',
              () =>
                void act('request', {
                  kind,
                  vehicle,
                  from,
                  to,
                  parcel,
                  pickupCity,
                  dropCity: kind === 'local' ? pickupCity : dropCity,
                  at: at.getTime(),
                }),
              !vehicle ||
                (signed &&
                  (!data ||
                    !from ||
                    !to ||
                    (parcelMode &&
                      (parcel.trim().length < 2 ||
                        pickupCity.trim().length < 2 ||
                        (kind === 'intercity' && dropCity.trim().length < 2))))),
            )}
        </View>
      )}
      {signed && list}
    </View>
  );
}
