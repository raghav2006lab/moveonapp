import React,{useState} from 'react';
import {View,Text,TextInput,Linking,Alert,Share} from 'react-native';
import {Button,Choice} from './components/Controls';
import {useTheme} from './theme';
import type {Act} from './TrialOptions';
import type {Place} from './places';
import {formatDeparture} from './format';

export type Extras={
  radius?:number; agreed?:boolean;
  messages?:{actor:string;text:string;at:number}[];
  bid?:{actor:string;id:string;amount:number};
};
export type Saved={
  favourites?:Place[];
  plans?:{at:number;id:string;days:number;from:Place;to:Place;vehicle:string;fare:number}[];
};

export function SavedTrips({state,drop,act,busy}:{state:Saved;drop:(p:Place)=>void;act:Act;busy:boolean}){
  const t=useTheme();
  return <>
    {!!state.plans?.length && <Text style={{color:t.primary,fontWeight:'800'}}>Planned pickups · IST</Text>}
    {state.plans?.map(p=><View key={p.id} style={{backgroundColor:t.bg,padding:12,gap:6,borderRadius:14}}>
      <Text style={{fontWeight:'700',color:t.text}}>{formatDeparture(new Date(p.at).toISOString())} · {p.days===7?'Weekly':p.days?'Daily':'Once'}</Text>
      <Text style={{color:t.text}}>{p.from.name} → {p.to.name} · {p.vehicle} ₹{p.fare}</Text>
      <Button disabled={busy} title={p.days?'Cancel series':'Remove pickup'} onPress={()=>act('unschedule',{planId:p.id})}/>
    </View>)}
    {!!state.favourites?.length && <Text style={{color:t.primary,fontWeight:'800'}}>Favourite destinations</Text>}
    {state.favourites?.map(p=><View key={p.lat+','+p.lng} style={{flexDirection:'row',alignItems:'center',gap:6}}>
      <Text accessibilityRole="button" style={{flex:1,color:t.text,paddingVertical:12}} onPress={()=>drop(p)}>★ {p.name}</Text>
      <Choice text="Remove" on={false} press={()=>act('favourite',{place:p,remove:true})}/>
    </View>)}
  </>;
}

export function RideTools({trip,driver,act,busy}:{
  trip:Extras & {from:Place;to:Place;vehicle:string;phase:string;fare:number;discount:number};
  driver:boolean;act:Act;busy:boolean;
}){
  const t=useTheme();
  const [draft,write]=useState(''),[amount,change]=useState('');
  const mine=driver?'driver':'passenger';
  const net=trip.fare-trip.discount;
  const input={color:t.text,padding:12,borderRadius:12,backgroundColor:t.surface,borderWidth:1,borderColor:t.border};
  const bid=trip.bid;
  function share(){
    const message='MoveOn test ride · '+trip.vehicle+' · '+trip.from.name+' → '+trip.to.name;
    Alert.alert('Share pickup and drop?',message,[
      {text:'Cancel',style:'cancel'},
      {text:'Open WhatsApp',onPress:()=>Linking.openURL('whatsapp://send?text='+encodeURIComponent(message))
        .catch(()=>Share.share({message})).catch(()=>Alert.alert('Sharing unavailable'))}
    ]);
  }
  return <View style={{gap:10,padding:12,backgroundColor:t.bg,borderRadius:16}}>
    <Text style={{color:t.primary,fontWeight:'800'}}>Trip chat</Text>
    {trip.messages?.slice(-8).map((m,i)=><View key={m.at+'-'+i}
      style={{alignSelf:m.actor===mine?'flex-end':'flex-start',maxWidth:'90%',borderRadius:14,padding:10,backgroundColor:m.actor===mine?t.primary:t.surface}}>
      <Text style={{color:m.actor===mine?'white':t.text}}>{m.text}</Text></View>)}
    <TextInput style={input} value={draft} onChangeText={write} maxLength={240} placeholder="Message about pickup" placeholderTextColor={t.sub}/>
    <Button title="Send message" disabled={!draft.trim()||busy} onPress={()=>{act('message',{text:draft});write('');}}/>
    {trip.phase==='accepted' && !trip.agreed && (bid?<>
      <Text style={{color:t.text}}>Proposed total ₹{bid.amount} · Current ₹{net}</Text>
      {bid.actor!==mine && <Button title={'Agree to ₹'+bid.amount} disabled={busy} onPress={()=>act('agree',{bidId:bid.id})}/>}
      <Button title={bid.actor===mine?'Withdraw offer':'Decline offer'} disabled={busy} onPress={()=>act('dismiss',{bidId:bid.id})}/>
    </>:net>=5 && <>
      <Text style={{color:t.text}}>Optional fare offer · ₹{Math.ceil(net*0.8)}–₹{Math.floor(net*1.2)}</Text>
      <TextInput value={amount} onChangeText={change} style={input} keyboardType="number-pad" placeholder="New total in rupees" placeholderTextColor={t.sub}/>
      <Button title="Propose fare" disabled={!amount||busy} onPress={()=>act('offer',{amount:Number(amount)})}/>
    </>)}
    {trip.agreed && <Text style={{color:t.primary,fontWeight:'700'}}>Agreed total ₹{net}</Text>}
    <Button title="Share route via WhatsApp" onPress={share}/>
  </View>;
}
