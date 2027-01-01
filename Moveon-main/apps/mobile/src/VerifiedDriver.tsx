import React,{useEffect,useState} from 'react';
import {NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {ScrollView,Text,TextInput,ActivityIndicator} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useAuth} from './auth/AuthContext';
import {useTheme} from './theme';
import {api} from './api/client';
import {PersonalInfo,Vehicles} from './components/RideSetup';
import {Button} from './components/Controls';
import {Dispatch} from './Dispatch';
import type {Profile} from './DriverHome';

const Stack=createNativeStackNavigator();
type Saved={profile:Profile|null};
function DriverAccount(){
 const t=useTheme();
 const {signOut}=useAuth();
 const [profile,setProfile]=useState<Profile|null>();
 const [editing,edit]=useState(false);
 const [error,fail]=useState('');
 const [city,setCity]=useState('');
 const [vehicle,select]=useState('');
 const [category,choose]=useState('TAXI');
 const [complete,ready]=useState(false);
 const [busy,wait]=useState(false);
 const [attempt,retry]=useState(0);
 useEffect(()=>{
   let active=true;
   api<Saved>('/dispatch/profile').then(({profile:p})=>{
     if(!active)return;
     setProfile(p);
     setCity(p?.city||'');
     choose(p?.vehicle==='Bike'?'BIKE_POOL':'TAXI');
   }).catch(e=>{if(active)fail(e.message)});
   return ()=>{active=false};
 },[attempt]);
 async function save(){
   wait(true);fail('');
   try {
     const cars=await api<{id:string;label:string}[]>('/profile/vehicles');
     const plate=cars.find(c=>c.id===vehicle)?.label;
     if(!plate)throw Error('Refresh and select your approved vehicle.');
     const result=await api<Saved>('/dispatch/profile',{method:'POST',body:{city,plate}});
     setProfile(result.profile);edit(false);
   }catch(e){fail((e as Error).message)}finally{wait(false)}
 }
 return <SafeAreaView style={{flex:1,backgroundColor:t.bg}}>
  {profile && !editing?<Dispatch profile={profile} edit={()=>{select('');edit(true)}}/>:
   <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:18,gap:14}}>
    <Text style={{color:t.text,fontSize:26,fontWeight:'800'}}>Driver account</Text>
    {profile===undefined ? error?<Button title="Retry" onPress={()=>{fail('');retry(attempt+1)}}/>:<ActivityIndicator/>:<>
     <PersonalInfo ready={ready}/>
     <Text style={{color:t.text}}>Driving city</Text>
     <TextInput value={city} onChangeText={setCity} maxLength={48} placeholder="City" placeholderTextColor={t.sub} style={{color:t.text,padding:14,borderColor:t.border,borderWidth:1,borderRadius:12}}/>
     <Text style={{color:t.sub}}>Choose your vehicle. Your selfie, licence and vehicle documents need approval before you can go online.</Text>
     {['TAXI','BIKE_POOL'].map(k=><Button key={k} title={(category===k?'✓ ':'')+(k==='TAXI'?'Cab, auto or mini-truck':'Bike')} onPress={()=>{choose(k);select('')}}/>)}
     <Vehicles key={category} cat={category} selected={vehicle} select={select}/>
     <Button title={busy?'Checking approval…':'Save and continue'} disabled={!complete||!vehicle||busy||city.trim().length<2} onPress={save}/>
     {profile&&<Button title="Back to drive" onPress={()=>{setProfile(undefined);edit(false);retry(attempt+1)}}/>}
    </>}
    {!!error&&<Text accessibilityRole="alert" style={{color:t.text}}>{error}</Text>}
    <Button title="Sign out" onPress={signOut}/>
   </ScrollView>}
 </SafeAreaView>
}
export function VerifiedDriver(){
 return <NavigationContainer><Stack.Navigator screenOptions={{headerShown:false}}>
   <Stack.Screen name="DriverAccount" component={DriverAccount}/>
 </Stack.Navigator></NavigationContainer>
}
