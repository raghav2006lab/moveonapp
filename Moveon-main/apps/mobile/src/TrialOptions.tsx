import {DeparturePicker} from './components/DeparturePicker';
import React,{useEffect,useState} from 'react';
import {View,Text,TextInput,Pressable} from 'react-native';
import {Button,Choice} from './components/Controls';
import {useTheme} from './theme';
import {api} from './api/client';
import type {Place} from './places';
export const modes=['Cab','Auto','Bike'] as const;
export type Mode=typeof modes[number];
export type Review={stars:number;comment:string};
export type Act=(action:string,extra:object)=>void;
type Offer={vehicle:Mode;fare:number;discount:number};

export function Compare({from,to,act,busy}:{from:Place;to:Place;act:Act;busy:boolean}){
  const t=useTheme();
  const [offers,set]=useState<Offer[]>([]),[error,report]=useState('');
  const [apply,toggle]=useState(false),[selected,pick]=useState<Mode>('Cab');
  const [later,plan]=useState(false),[at,date]=useState(()=>new Date(Date.now()+3600000)),[days,repeat]=useState(0);
  const [draft,type]=useState(''),[code,redeem]=useState('');
  const [retry,refresh]=useState(0);
  useEffect(()=>{
    let live=true;
    report('');set([]);
    api<{choices:Offer[]}>('/instant',{method:'POST',body:{role:'passenger',action:'quotes',from,to,code}})
      .then(r=>{if(live)set(r.choices);}).catch(e=>{if(live)report(e.message);});
    return ()=>{live=false;};
  },[from,to,retry,code]);
  const current=offers.find(o=>o.vehicle===selected);
  const price=(o:Offer)=>o.fare-(apply?o.discount:0);
  return <View style={{gap:10}}>
    <View style={{flexDirection:'row',gap:8}}>
      <Choice text="Now" on={!later} press={()=>plan(false)}/>
      <Choice text="Schedule" on={later} press={()=>{plan(true);toggle(false);redeem('');}}/>
    </View>
    {later?<><DeparturePicker value={at} onChange={date}/>
      <View style={{flexDirection:'row',gap:6,flexWrap:'wrap'}}>{[0,1,7].map(n=>
        <Choice key={n} text={n===0?'Once':n===1?'Daily':'Weekly'} on={days===n} press={()=>repeat(n)}/>)}</View>
      <Text style={{color:t.sub}}>Standard fares · Keep either test app online during the two-minute pickup window. A driver must accept.</Text>
    </>:<>
      <TextInput style={{color:t.text,padding:10,borderWidth:1,borderRadius:12,borderColor:t.border}} value={draft}
        placeholder="Promo code" placeholderTextColor={t.sub} autoCapitalize="characters" maxLength={16} onChangeText={type}/>
      <Choice text={code?'Remove '+code:'Apply promo'} on={!!code} press={()=>{
        const next=code?'':draft.trim().toUpperCase();redeem(next);toggle(!!next);
      }}/>
    </>}
    <Text style={{color:t.text,fontWeight:'700'}}>{error||(!current?'Comparing fares…':'Choose a test ride')}</Text>
    {offers.map(o=><Pressable key={o.vehicle} accessibilityRole="radio"
      accessibilityState={{checked:o.vehicle===selected}} onPress={()=>pick(o.vehicle)}
      style={{flexDirection:'row',justifyContent:'space-between',padding:14,borderRadius:14,
        borderWidth:2,borderColor:o.vehicle===selected?t.primary:t.border}}>
      <Text style={{color:t.text,fontWeight:'700'}}>{o.vehicle} · {o.vehicle==='Cab'?4:o.vehicle==='Auto'?3:1} seats</Text>
      <Text style={{color:t.primary,fontWeight:'800'}}>₹{price(o)}</Text>
    </Pressable>)}
    {!later && !code && !!current?.discount && <Choice text={'Use ₹'+current.discount+' test discount'} on={apply} press={()=>toggle(!apply)}/>}
    {current && <Button disabled={busy} title={(later?'Schedule ':'Request ')+selected+' · ₹'+price(current)}
      onPress={()=>act(later?'schedule':'request',{vehicle:selected,apply,total:price(current),code,at:at.getTime(),days})}/>}
    <Button disabled={busy} title="Refresh fares" onPress={()=>refresh(retry+1)}/>
  </View>;
}

export function Countdown({seconds}:{seconds:number}){
  const [left,set]=useState(seconds);
  const t=useTheme();
  useEffect(()=>{
    const end=Date.now()+seconds*1000;
    set(seconds);
    const id=setInterval(()=>set(Math.max(0,Math.ceil((end-Date.now())/1000))),1000);
    return ()=>clearInterval(id);
  },[seconds]);
  return <Text style={{fontWeight:'800',color:t.primary}}>{left?left+' seconds remaining':'Offer expired'}</Text>;
}

export function Rating({act,busy}:{act:Act;busy:boolean}){
  const t=useTheme();
  const [stars,rate]=useState(0),[comment,edit]=useState('');
  return <View style={{gap:10}}>
    <Text style={{color:t.text}}>How was your ride?</Text>
    <View style={{flexDirection:'row'}}>{[1,2,3,4,5].map(i=>
      <Pressable key={i} accessibilityLabel={i+' stars'} onPress={()=>rate(i)}>
        <Text style={{fontSize:31,color:i<=stars?'#CF8700':t.sub,padding:4}}>★</Text>
      </Pressable>)}</View>
    <TextInput placeholder="Optional review" placeholderTextColor={t.sub} value={comment} maxLength={200}
      style={{color:t.text,padding:10,borderWidth:1,borderRadius:10,borderColor:t.border}} onChangeText={edit}/>
    <Button title="Submit rating" disabled={!stars||busy} onPress={()=>act('review',{stars,comment})}/>
  </View>;
}

export function DriverSetup({verified}:{verified:boolean}){
  const t=useTheme();
  const [profile,set]=useState<{full_name:string;email:string}>();
  const [name,edit]=useState(''),[email,address]=useState(''),[message,show]=useState('');
  useEffect(()=>{api<{full_name:string;email:string}>('/profile').then(p=>{
    set(p);edit(p.full_name||'');address(p.email||'');
  }).catch(e=>show(e.message));},[]);
  const style={color:t.text,padding:10,borderWidth:1,borderRadius:10,borderColor:t.border};
  return <View style={{gap:10}}>
    <Text style={{color:t.text}}>Phone verified · {verified?'Test licence and UAT-CAR approved':'Test licence or vehicle pending'}</Text>
    <Text style={{color:t.sub}}>Use fictional details only. Auto and bike are simulated with the same test vehicle.</Text>
    {profile && <>
      <TextInput style={style} value={name} onChangeText={edit} placeholder="Test name" placeholderTextColor={t.sub}/>
      <TextInput style={style} value={email} onChangeText={address} placeholder="Test email" placeholderTextColor={t.sub} autoCapitalize="none"/>
      <Button title="Save test profile" onPress={async()=>{
        try{await api('/profile',{method:'PATCH',body:{fullName:name,email}});show('Profile saved');}
        catch(e){show((e as Error).message);}
      }}/>
    </>}
    {!!message && <Text style={{color:t.text}}>{message}</Text>}
  </View>;
}
