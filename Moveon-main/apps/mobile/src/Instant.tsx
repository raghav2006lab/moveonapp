import {DriverHome,Profile} from './DriverHome';
import {Pressable} from 'react-native';
import {DriverOnboarding} from './DriverOnboarding';
import {enableAlerts,disableAlerts,alertsOn} from './alerts';
import {RideTools,SavedTrips,Extras,Saved} from './TripExtras';
import {Alert} from 'react-native';
import {gpsEnabled,startGPS,stopGPS} from './tripLocation';
import {Compare,Countdown,Rating,Mode,Review} from './TrialOptions';
import * as Notifications from 'expo-notifications';
import {Vibration} from 'react-native';
import {Choice} from './components/Controls';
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
  waiting:'Looking for a driver',
  accepted:'Driver on the way',
  riding:'Trip in progress',
  completed:'Trip complete · no payment due',
  cancelled:'Request cancelled'
};
type Snapshot = Saved & {
  sandbox?:boolean;link?:string;paused?:boolean;testFees?:number;rewards?:{rides?:number;invited?:boolean;credit?:number}; reviews?:Review[]; wallet?:Ledger; verified?:boolean; online:boolean; minutes?:number; position?:Point;
  trip?:Extras & {checkout?:boolean;cancelFee?:number;alert?:string;review?:Review;vehicle:Mode;discount:number;remaining:number;percent?:number;fare:number;id:string;phase:keyof typeof labels;from:Place;to:Place;pin?:string};
};

export function DriverGate() {
  const {status,configured,signOut}=useAuth();
  const [mode,selectMode]=useState('');
  const [retry,reload]=useState(0);
  useEffect(()=>{
    if(status!=='signedIn')return;
    let active=true;
    api<{mode:string;driverApplications?:boolean}>('/health')
      .then(r=>{if(active)selectMode(r.mode==='full'&&r.driverApplications?'applications':r.mode);})
      .catch(()=>{if(active)selectMode('unavailable');});
    return ()=>{active=false;};
  },[status,retry]);
  const t=useTheme();
  if(status==='signedIn' && mode==='applications')return <DriverOnboarding/>;
  if(status==='signedIn'&&mode==='ride-preview')return <DriverHome>{(profile,edit,simulated)=><Panel driver profile={profile} edit={edit} simulated={simulated}/>}</DriverHome>;
  if(configured && status==='signedOut') return <LoginScreen/>;
  return <SafeAreaView style={{flex:1,backgroundColor:t.bg}}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:20,gap:16}}>
      <Text style={{color:t.primary,fontSize:26,fontWeight:'800'}}>MoveOn Driver</Text>
      <Text style={{color:t.text}}>{mode==='ride-preview'?'Test rides only · No real payments or emergency services':'Driver access'}</Text>
      {!configured ? <Text style={{color:t.text}}>Set the preview API address to sign in.</Text>
        : status==='signedIn' ? <>
          <>
            <Text style={{color:t.text}}>{mode?'Driver applications are unavailable on this server.':'Connecting…'}</Text>
            <Button title="Retry" onPress={()=>reload(retry+1)}/>
          </>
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

function Panel({driver,profile,edit,simulated}:{driver:boolean;profile?:Profile;edit?:()=>void;simulated?:boolean}) {
  const {signOut}=useAuth();
  const [page,open]=useState('Drive');
  const [here,locate]=useState<Point>();
  const t=useTheme();
  const [state,set]=useState<Snapshot>();
  const [from,pick]=useState<Place|null>(null),[to,drop]=useState<Place|null>(null);
  const [pin,enter]=useState(''),[error,report]=useState(''),[busy,wait]=useState(false);
  const [sharing,share]=useState(false);
  const vehicle=profile?.vehicle??'Cab';
  const [code,invite]=useState('');
  const [background,track]=useState(false);
  const [push,enabled]=useState(false);
  useEffect(()=>{alertsOn().then(enabled).catch(()=>{});},[]);
  const seq=useRef(0);
  const trip=state?.trip, phase=trip?.phase;
  const matched=phase==='accepted'||phase==='riding';
  const idle=!trip||phase==='completed'||phase==='cancelled';
  useEffect(()=>{if(driver&&!idle)open('Drive');},[driver,idle]);
  const destination=phase==='riding'?trip?.to:trip?.from;
  const current=useRef<string|undefined>();
  current.current=matched?trip?.id:undefined;
  useEffect(()=>{
    if(!driver||!state)return;
    let alive=true;
    if(!matched || !trip){
      track(false);
      void stopGPS().catch(()=>{});
    }else void gpsEnabled(trip.id).then(ok=>{if(alive)track(ok);}).catch(()=>{});
    return ()=>{alive=false;};
  },[driver,matched,trip?.id,!!state]);
  async function changeGPS(id:string){
    try{
      if(background){await stopGPS();track(false);return;}
      await startGPS(id,gpsMode);
      if(current.current!==id){await stopGPS();return;}
      track(true);
    }catch(e){report((e as Error).message);}
  }
  const notified=useRef('');
  const gpsMode=matched && trip?trip.vehicle:vehicle;
  useEffect(()=>{
    if(!trip) return;
    const key=trip.id+trip.phase;
    if(notified.current===key) return;
    notified.current=key;
    if(driver && trip.phase==='waiting' || !driver && trip.phase==='accepted'){
      Vibration.vibrate(300);
      void Notifications.getPermissionsAsync().then(p=>p.granted?
        Notifications.scheduleNotificationAsync({content:{title:'MoveOn · Test ride',
          body:driver?'Nearby pickup request':'Your driver accepted',sound:'default'},trigger:null}):undefined).catch(()=>{});
    }
  },[trip?.id,phase,driver]);
  const style={color:t.text,fontSize:16};

  async function send(action:string,extra:object={}) {
    const n=++seq.current;
    try {
      const next=await api<Snapshot>('/instant',{method:'POST',
        body:{role:driver?'driver':'passenger',action,...extra}});
      if(n===seq.current){
        if(action==='location'){locate((extra as {position:Point}).position);}
        set(next);
        if(next.link && next.link.startsWith('https://payments-test.cashfree.com/'))
          await Linking.openURL(next.link);
      }
    } catch(e) {
      if(n===seq.current) {if(action==="location")share(false);report((e as Error).message);set(old=>old && {...old,position:undefined,minutes:undefined});}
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
        if(!(await Location.getForegroundPermissionsAsync()).granted&&!(await Location.requestForegroundPermissionsAsync()).granted){
          report('Allow location to go online.'); return;
        }
        if(!await Location.hasServicesEnabledAsync()){report('Turn on GPS and try again.');return;}
        locate(undefined);
        share(true);
      } else {
        if(action==='offline') share(false);
        await send(action,{...extra,id:trip?.id,...(action==='request'||action==='schedule'?{from,to}:{}),...(action==='start'?{pin}:{})});
      }
    } catch(e){report((e as Error).message);} finally {locked.current=false;wait(false);}
  }
  useEffect(()=>{enter('');},[trip?.id,phase]);
  useEffect(()=>{
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    async function sync(){
      if(!locked.current && AppState.currentState==='active'){
        if(sharing){
          try {
            const {coords}=await Promise.race([Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced}),
              new Promise<never>((_,reject)=>setTimeout(reject,15000))]);
            if(active && !locked.current && AppState.currentState==='active')
              await send('location',{vehicle:gpsMode,position:{lat:coords.latitude,lng:coords.longitude}});
          } catch {
            if(active){share(false);report('Location unavailable. Check GPS and go online again.');}
          }
        } else await send('status');
      }
      if(active) timer=setTimeout(sync,5000);
    }
    void sync();
    return ()=>{active=false;clearTimeout(timer);};
  },[sharing,gpsMode]);
  const button=(title:string,action:string,disabled=false)=>
    <Button title={title} disabled={busy||disabled} onPress={()=>act(action)}/>;
  const map=(title:string,p:Point)=><Button title={title}
    onPress={()=>Linking.openURL('https://www.google.com/maps/search/?api=1&query='+p.lat+','+p.lng)
      .catch(()=>report('Could not open maps.'))}/>;
  return <View style={{backgroundColor:t.surface,padding:16,borderRadius:18,gap:12}}>
    {!!error && <Text accessibilityRole="alert" style={style}>{error}</Text>}
    {state?.paused && <Text style={style}>New rides paused by the test administrator</Text>}
    {!!state?.testFees && <Text style={style}>Recent simulated cancellation fees · ₹{state.testFees}</Text>}
    {driver&&profile&&<>
      <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}>
        <Text style={{color:t.primary,fontSize:21,fontWeight:'800'}}>MoveOn Driver</Text>
        <Text style={{backgroundColor:'#102842',color:'white',padding:11,borderRadius:22,fontWeight:'800'}}>₹{((state?.wallet?.gross??0)/100).toFixed(2)}</Text>
      </View>
      {idle&&<View style={{flexDirection:'row',backgroundColor:t.bg,borderRadius:16,padding:4}}>
        {['Drive','Earnings','Account'].map(item=><Pressable key={item} accessibilityRole="tab" accessibilityState={{selected:item===page}}
          onPress={()=>open(item)} style={{flex:1,alignItems:'center',paddingVertical:12,borderRadius:12,backgroundColor:item===page?t.primary:t.bg}}>
          <Text style={{fontWeight:'700',color:item===page?'white':t.sub}}>{item}</Text></Pressable>)}
      </View>}
      {page==='Drive'&&<>
        {idle&&<><LiveDriverMap position={here}/>{!here&&<Text style={{color:t.sub}}>Chandigarh preview · GPS pin appears after GO</Text>}</>}
        <Text style={{color:sharing&&here&&state?.online?t.success:t.text,fontSize:22,fontWeight:'800'}}>
          {background?'Trip GPS active':!sharing?'You’re offline':!here?'Finding your location…':state?.online?'You’re online':'Reconnecting…'}
        </Text>
        {idle&&<Text style={style}>{profile.colour} {profile.model} · {profile.vehicle} · {profile.plate}</Text>}
        {!sharing?<Pressable accessibilityRole="button" accessibilityLabel="Go online and share location" disabled={busy||!state?.verified||state.paused&&!matched}
          onPress={()=>act('online')} style={{alignSelf:'center',backgroundColor:state?.verified?t.primary:t.sub,width:86,height:86,borderRadius:43,justifyContent:'center',alignItems:'center',borderWidth:5,borderColor:t.soft}}>
          <Text style={{color:'white',fontSize:25,fontWeight:'900'}}>GO</Text></Pressable>:idle&&button('Go offline','offline')}
        {state&&!state.verified&&<Text style={style}>Your test licence or vehicle needs approval.</Text>}
        {idle&&<Text style={{color:t.sub,textAlign:'center'}}>{sharing?'Keep Driver open for nearby requests.':'Tap GO to share GPS while using Driver.'}</Text>}
      </>}
      {page==='Account'&&<>
        <Text style={{...style,fontSize:23,fontWeight:'800'}}>{profile.name}</Text>
        <Text style={style}>{profile.city} · {profile.vehicle} · {profile.plate}</Text>
        <Text style={style}>{profile.colour} {profile.model}</Text>
        <Text style={{color:t.sub}}>Test documents · Simulated    /    Invite TRIAL20</Text>
        {sharing?<Button title="Go offline to edit or sign out" onPress={()=>act('offline')}/>:<>
          <Button title="Edit driver details" onPress={()=>edit?.()}/>
          <Button title="Sign out" onPress={signOut}/>
        </>}
      </>}
      <Text style={{color:t.sub,fontSize:12}}>Test rides only · No real payments or emergency services</Text>
    </>}
    {(!driver||page==='Account'&&!simulated)&&<Choice text={push?'Disable push alerts':'Enable push alerts'} on={push} press={async()=>{
      try{if(push)await disableAlerts();else await enableAlerts();enabled(!push);}
      catch(e){report((e as Error).message);}
    }}/>}
    {!state && button('Refresh ride status','status')}
    {page==='Drive'&&trip && <>
      <Text style={{...style,fontWeight:'800'}}>{driver && phase==='waiting'?'New pickup request':labels[trip.phase]}</Text>
      {phase==='waiting' && <Text style={style}>Search radius · {trip.radius} km</Text>}
      {phase==='waiting' && <Countdown key={trip.id} seconds={trip.remaining}/>}
      <Text style={style}>{trip.vehicle} · {trip.from.name} → {trip.to.name}</Text>
      <Text style={style}>Test fare · ₹{trip.fare-trip.discount} {trip.discount?`(₹${trip.discount} saved)`:''}</Text>
      {matched && state?.position && destination && <>
        <Text style={style}>Approx. {state.minutes} min to {phase==='riding'?'drop':'pickup'} · excludes traffic</Text>
        <LiveDriverMap position={state.position} target={destination}/>
      </>}
      {driver && matched && <Text style={style}>Locked commission · {trip.percent}%</Text>}
      {!driver && phase==='completed' && (trip.review?<Text style={style}>Rated {trip.review.stars}/5</Text>:<Rating key={trip.id} act={act} busy={busy}/>)}
      {trip.pin && <Text style={style}>Start PIN · {trip.pin} — share only at pickup</Text>}
      {!driver && matched && (state?.position ? map('View latest driver location',state.position)
        : <Text style={style}>Waiting for driver GPS…</Text>)}
      {matched && <>
        <Button title={trip.alert && trip.alert!=='Resolved'?'Test SOS · '+trip.alert:'Send test SOS'}
          color="#AB2636" disabled={busy||!!trip.alert&&trip.alert!=='Resolved'}
          onPress={()=>Alert.alert('Test alert only','Only the preview dashboard receives this. No emergency services or contacts will be called.',
            [{text:'Back',style:'cancel'},{text:'Send test SOS',onPress:()=>act('sos')}])}/>
        {driver && (sharing||background) && <Button title={background?'Stop background GPS':'Enable GPS while navigating'}
          onPress={()=>background?changeGPS(trip.id):Alert.alert('Share GPS in the background?',
            'During this test ride the passenger and test admin can see your location even when you switch apps. Stop anytime. Maximum 4 hours.',
            [{text:'Skip',style:'cancel'},{text:'Continue',onPress:()=>changeGPS(trip.id)}])}/>}
      </>}
      {driver && matched && destination && map(phase==='riding'?'Open drop in Maps':'Open pickup in Maps',destination)}
      {driver && phase==='waiting' && button('Accept pickup','accept',!sharing)}
      {driver && phase==='accepted' && <>
        <TextInput value={pin} onChangeText={enter} maxLength={4} keyboardType="number-pad"
          placeholder="Passenger PIN" placeholderTextColor={t.sub}
          style={{...style,padding:14,borderWidth:1,borderColor:t.border,borderRadius:12}}/>
        {button('Start trip','start',!sharing||!!trip.bid||pin.length!==4)}
      </>}
      {matched && <RideTools key={trip.id} trip={trip} driver={driver} act={act} busy={busy}/>}
      {phase==='riding' && (trip.checkout ? <>
        <Text style={style}>Sandbox checkout · No real money. Use test details only.</Text>
        {!driver && <>{button('Open Cashfree sandbox','pay')}{button('Verify payment','verify')}</>}
        {driver && <Text style={style}>Waiting for payment confirmation</Text>}
      </>:driver && <>
        {button('Complete · simulate cash received','finish')}
        {state?.sandbox && button('End ride · request sandbox payment','checkout')}
      </>)}
      {phase==='waiting' && button(driver?'Decline':'Cancel ride','cancel')}
      {driver && phase==='accepted' && <Text style={style}>If you cancel, the passenger can be matched again at the original price unless a test SOS was raised.</Text>}
      {phase==='accepted' && <Button disabled={busy} title="Cancel ride"  onPress={()=>Alert.alert('Cancel test ride?',
        trip.cancelFee?'Simulated cancellation fee ₹'+trip.cancelFee:'No fee now. A ₹25 test fee applies after two minutes unless a test SOS was raised.',
        [{text:'Keep ride',style:'cancel'},{text:'Cancel ride',onPress:()=>act('cancel',{confirmFee:trip.cancelFee||0})}])}/>}
    </>}
    {driver && page==="Account" && !!state?.reviews?.length && <Text style={style}>Latest rating · {state.reviews[0].stars}/5 {state.reviews[0].comment}</Text>}
    {driver && page==="Earnings" && state?.wallet && <TrialEarnings wallet={state.wallet} verified={!!state.verified} busy={busy} act={act}/>}
    {!driver && state && idle && <>
      <Text style={style}>{state.online?'Test driver online':'Driver offline · requests expire after 2 minutes'}</Text>
      <SavedTrips state={state} drop={drop} act={act} busy={busy}/>
      <PlaceField label="Pickup" value={from} onChange={pick}/>
      <PlaceField label="Drop" value={to} onChange={drop}/>
      {to && !state.favourites?.some(p=>p.lat===to.lat&&p.lng===to.lng) &&
        <Choice text="☆ Save destination" on={false} press={()=>act('favourite',{place:to})}/>}
      {from && to && <RoutePreview points={[from,to]}/>}
      {!state.rewards?.rides && !state.rewards?.invited && <>
        <TextInput placeholder="Driver invite code" placeholderTextColor={t.sub} style={style} value={code} onChangeText={invite}/>
        <Button title="Apply invite · ₹20 after first ride" disabled={!code||busy} onPress={()=>act('invite',{code:code.trim().toUpperCase()})}/>
      </>}
      {state.rewards?.invited && <Text style={style}>{state.rewards.rides?'Test credit ₹'+(state.rewards.credit||0):'Invite applied'}</Text>}
      {from && to && <Compare key={JSON.stringify([from,to,state.rewards])} from={from} to={to} act={act} busy={busy}/>}
    </>}
  </View>;
}
