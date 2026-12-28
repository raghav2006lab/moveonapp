import React,{useState} from 'react';
import {View,Text,TextInput,Alert} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '../navigation/types';
import {api} from '../api/client';
import {Ride} from '../api/listings';
import {useTheme} from '../theme';
import {useAuth,phoneForServer} from '../auth/AuthContext';
import {Action} from './RouteActions';
import {RideCard} from './RideCard';

type Feed={routes:{id:string;origin:string;destination:string;date?:string;seats:number;rides:Ride[]}[];notices:{id:string;title:string;body:string}[]};
export function Updates(){
 const nav=useNavigation<NativeStackNavigationProp<RootStackParamList>>();
 const t=useTheme();
 const [feed,set]=useState<Feed>();
 const {status}=useAuth();
 React.useEffect(()=>{if(status!=='signedIn')set(undefined)},[status]);
 if(status!=='signedIn')return null;
 async function load(){set(await api<Feed>('/ride-updates'))}
 return <View style={{gap:8}}>
  <Action label={feed?'Close updates':'Ride updates & saved searches'} run={()=>feed?set(undefined):load()}/>
  {feed&&<>
   <Action label="Refresh availability" run={load}/>
   {!feed.routes.length&&!feed.notices.length&&<Text style={{color:t.text}}>No updates yet. Watch a route from your search results.</Text>}
   {feed.routes.map(r=><View key={r.id} style={{gap:6,padding:12,backgroundColor:t.surface,borderRadius:16}}>
    <Text style={{color:t.text,fontWeight:'700'}}>{r.origin} → {r.destination} · {r.date||'Any day'} · {r.seats} seat(s)</Text>
    {!r.rides.length&&<Text style={{color:t.text}}>No seats available yet.</Text>}
    {r.rides.map(ride=><RideCard key={ride.listingId} ride={ride} onPress={ride.isDemo?undefined:()=>nav.navigate('RideDetail',{ride,seats:r.seats})}/>)}
    <Action label="Stop watching" run={async()=>{await api('/ride-requests/remove',{method:'POST',body:{id:r.id}});await load()}}/>
   </View>)}
   {feed.notices.map(n=><Text key={n.id} style={{color:t.text}}>{n.title} · {n.body}</Text>)}
  </>}
 </View>
}

type Contact={id:string;name:string;phone:string};
export function Contacts(){
 const t=useTheme(),path='/profile/emergency-contacts';
 const [items,set]=useState<Contact[]>([]),[name,setName]=useState(''),[phone,setPhone]=useState('');
 const style={color:t.text,borderWidth:1,borderColor:t.border,borderRadius:12,padding:12};
 async function load(){set(await api<Contact[]>(path))}
 React.useEffect(()=>{load().catch(e=>Alert.alert('Contacts',e.message))},[]);
 return <View style={{gap:8}}>
  <Text style={{color:t.text}}>Add a trusted person with their permission. Saving a contact sends no alert.</Text>
  {items.map(c=><View key={c.id}>
   <Text style={{color:t.text}}>{c.name} · {c.phone}</Text>
   <Action label="Remove contact" run={()=>Alert.alert('Remove '+c.name+'?',undefined,[{text:'Cancel'},{text:'Remove',onPress:()=>api(path+'/'+c.id,{method:'DELETE'}).then(load).catch(e=>Alert.alert('Contacts',e.message))}])}/>
  </View>)}
  <TextInput style={style} value={name} onChangeText={setName} placeholder="Contact name" placeholderTextColor={t.text} maxLength={60}/>
  <TextInput style={style} value={phone} onChangeText={setPhone} placeholder="Mobile number" placeholderTextColor={t.text} keyboardType="phone-pad"/>
  <Action label="Save contact" run={async()=>{await api(path,{method:'POST',body:{name,phone:phoneForServer(phone)}});setName('');setPhone('');await load()}}/>
 </View>
}
