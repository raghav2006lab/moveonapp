import {TrialEarnings, Ledger} from './TrialEarnings';
import {LiveDriverMap} from './LiveDriverMap';
import React, {useEffect, useRef, useState} from 'react';
import {AppState, Linking, ScrollView, Text, TextInput, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import {api} from './api/client';
import {useAuth} from './auth/AuthContext';
import {Preview, useTheme} from './theme';
import {LoginScreen} from './screens/LoginScreen';
import {Button} from './components/Controls';
import {PlaceField} from './components/SearchCard';
import {RoutePreview} from './components/RoutePreview';
import type {Place} from './places';

type Point = Pick<Place,'lat'|'lng'>;
const labels = {
  waiting:'Finding a driver within 5 km · up to 2 min',
  accepted:'Driver on the way',
  riding:'Trip in progress',
  completed:'Trip complete · no payment due',
  cancelled:'Request cancelled'
};
type Snapshot = {
  wallet?:Ledger; verified?:boolean; online:boolean; minutes?:number; position?:Point;
  trip?:{percent?:number;fare:number;id:string;phase:keyof typeof labels;from:Place;to:Place;pin?:string};
};

export function DriverGate() {
  const {status,configured,signOut}=useAuth();
  const t=useTheme();
  if(configured && status==='signedOut') return <LoginScreen/>;
  return <SafeAreaView style={{flex:1,backgroundColor:t.bg}}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:20,gap:16}}>
      <Text style={{color:t.primary,fontSize:26,fontWeight:'800'}}>MoveOn Driver</Text>
      <Text style={{color:t.text}}>Test rides only · No payments or emergency services</Text>
      {!configured ? <Text style={{color:t.text}}>Set the preview API address to sign in.</Text>
        : status==='signedIn' ? <>
          <Panel driver/>
          <Button title="Sign out" onPress={signOut}/>
        </> : <Text style={{color:t.text}}>Restoring session…</Text>}
    </ScrollView>
  </SafeAreaView>;
}

export function InstantEntry() {
  const preview=React.useContext(Preview);
  const {status,promptLogin,session}=useAuth();
  const [open,setOpen]=useState(false);
  if(!preview) return null;
  return <View style={{gap:12}}>
    <Button title={open?'Hide instant ride':'Ride now · Test pickup and drop'}
      onPress={()=>status==='signedIn'?setOpen(!open):promptLogin(true)}/>
    {open && status==='signedIn' && <Panel key={session} driver={false}/>}
  </View>;
}

function Panel({driver}:{driver:boolean}) {
  const t=useTheme();
  const [state,set]=useState<Snapshot>();
  const [from,pick]=useState<Place|null>(null),[to,drop]=useState<Place|null>(null);
  const [pin,enter]=useState(''),[error,report]=useState(''),[busy,wait]=useState(false);
  const [sharing,share]=useState(false);
  const seq=useRef(0);
  const trip=state?.trip, phase=trip?.phase;
  const matched=phase==='accepted'||phase==='riding';
  const idle=!trip||phase==='completed'||phase==='cancelled';
  const destination=phase==='riding'?trip?.to:trip?.from;
  const style={color:t.text,fontSize:16};

  async function send(action:string,extra:object={}) {
    const n=++seq.current;
    try {
      const next=await api<Snapshot>('/instant',{method:'POST',
        body:{role:driver?'driver':'passenger',action,...extra}});
      if(n===seq.current) set(next);
    } catch(e) {
      if(n===seq.current) {report((e as Error).message);set(old=>old && {...old,position:undefined,minutes:undefined});}
    }
  }
  const locked=useRef(false);
  async function act(action:string,extra:object={}) {
    if(locked.current) return;
    locked.current=true;
    wait(true);
    report('');
    try {
      if(action==='online'){
        if(!(await Location.requestForegroundPermissionsAsync()).granted){
          report('Allow location to go online.'); return;
        }
        share(true);
      } else {
        if(action==='offline') share(false);
        await send(action,{...extra,id:trip?.id,...(action==='request'?{from,to}:{}),...(action==='start'?{pin}:{})});
      }
    } finally {locked.current=false;wait(false);}
  }
  useEffect(()=>{enter('');},[trip?.id,phase]);
  useEffect(()=>{
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    async function sync(){
      if(!locked.current && AppState.currentState==='active'){
        if(sharing){
          try {
            const {coords}=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced});
            if(active && !locked.current && AppState.currentState==='active')
              await send('location',{position:{lat:coords.latitude,lng:coords.longitude}});
          } catch {
            if(active){share(false);report('Location unavailable. Check GPS and go online again.');}
          }
        } else await send('status');
      }
      if(active) timer=setTimeout(sync,5000);
    }
    void sync();
    return ()=>{active=false;clearTimeout(timer);};
  },[sharing]);
  const button=(title:string,action:string,disabled=false)=>
    <Button title={title} disabled={busy||disabled} onPress={()=>act(action)}/>;
  const map=(title:string,p:Point)=><Button title={title}
    onPress={()=>Linking.openURL('https://www.google.com/maps/search/?api=1&query='+p.lat+','+p.lng)
      .catch(()=>report('Could not open maps.'))}/>;
  return <View style={{backgroundColor:t.surface,padding:16,borderRadius:18,gap:12}}>
    {!!error && <Text accessibilityRole="alert" style={style}>{error}</Text>}
    {!state && button('Refresh ride status','status')}
    {driver && <>
      <Text style={style}>{sharing?(state?.online?'Online · Keep this screen open':'Getting location…'):'Offline · Only share GPS while this screen is open'}</Text>
      {sharing ? !matched && button('Go offline','offline') : button('Go online and share location','online')}
    </>}
    {trip && <>
      <Text style={{...style,fontWeight:'800'}}>{driver && phase==='waiting'?'New pickup request':labels[trip.phase]}</Text>
      <Text style={style}>{trip.from.name} → {trip.to.name}</Text>
      <Text style={style}>Estimated fare · ₹{trip.fare} · Test only</Text>
      {matched && state?.position && destination && <>
        <Text style={style}>Approx. {state.minutes} min to {phase==='riding'?'drop':'pickup'} · excludes traffic</Text>
        <LiveDriverMap position={state.position} target={destination}/>
      </>}
      {driver && matched && <Text style={style}>Locked commission · {trip.percent}%</Text>}
      {trip.pin && <Text style={style}>Start PIN · {trip.pin} — share only at pickup</Text>}
      {!driver && matched && (state?.position ? map('View latest driver location',state.position)
        : <Text style={style}>Waiting for driver GPS…</Text>)}
      {driver && matched && destination && map(phase==='riding'?'Open drop in Maps':'Open pickup in Maps',destination)}
      {driver && phase==='waiting' && button('Accept pickup','accept',!sharing)}
      {driver && phase==='accepted' && <>
        <TextInput value={pin} onChangeText={enter} maxLength={4} keyboardType="number-pad"
          placeholder="Passenger PIN" placeholderTextColor={t.sub}
          style={{...style,padding:14,borderWidth:1,borderColor:t.border,borderRadius:12}}/>
        {button('Start trip','start',!sharing||pin.length!==4)}
      </>}
      {driver && phase==='riding' && button('Complete · simulate cash received','finish')}
      {!idle && phase!=='riding' && button(driver&&phase==='waiting'?'Decline':'Cancel ride','cancel')}
    </>}
    {driver && state?.wallet && <TrialEarnings wallet={state.wallet} verified={!!state.verified} busy={busy} act={act}/>}
    {!driver && state && idle && <>
      <Text style={style}>{state.online?'Test driver online':'Driver offline · requests expire after 2 minutes'}</Text>
      <PlaceField label="Pickup" value={from} onChange={pick}/>
      <PlaceField label="Drop" value={to} onChange={drop}/>
      {from && to && <RoutePreview points={[from,to]}/>}
      {button('Request test ride','request',!from||!to)}
    </>}
  </View>;
}
