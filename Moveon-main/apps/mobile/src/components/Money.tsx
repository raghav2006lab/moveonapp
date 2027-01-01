import React,{useState,useEffect} from 'react';
import {View,Text,TextInput,Alert,Linking} from 'react-native';
import {api} from '../api/client';
import {rupees} from '../format';
import {useTheme} from '../theme';
import {Button} from './Controls';

type Info={enabled:boolean;available:number;balance:number;verified:boolean;open?:{id:string;kind:string;amount:number}};
type Result={state:string;url?:string};
export function Money({trip}:{trip?:string}){
 const t=useTheme();
 const [data,set]=useState<Info>(),[amount,type]=useState(''),[busy,wait]=useState(false),[error,fail]=useState('');
 const [show,toggle]=useState(!trip);
 async function refresh(){
   try{set(await api<Info>('/money'))}catch(e){fail((e as Error).message)}
 }
 useEffect(()=>{if(show)void refresh()},[show]);
 const paise=/^[1-9]\d{0,4}$/.test(amount)?Number(amount)*100:0;
 async function submit(kind:string,value:number){
   wait(true);fail('');
   try{
     const r=await api<Result>('/money',{method:'POST',body:{kind,amount:value,trip,id:data?.open?.id}});
     if(r.url)await Linking.openURL(r.url);
     else Alert.alert(r.state==='confirmed'?'Confirmed':r.state==='failed'?'Transaction failed':'Still processing',
         r.state==='pending'?'Check the status here before trying again.':undefined);
     type('');
   }catch(e){fail((e as Error).message)}
   finally{await refresh();wait(false)}
 }
 function confirm(kind:string,value:number){
   const label=kind==='withdraw'?'Withdraw':kind==='tip'?'Tip':'Add';
   Alert.alert(label+' '+rupees(value)+'?',kind==='withdraw'?'Send to your verified bank account.':kind==='tip'?'The driver or host receives the full tip.':'Add ride credit through Cashfree. Ride credit cannot be withdrawn.',
     [{text:'Cancel',style:'cancel'},{text:'Continue',onPress:()=>void submit(kind,value)}]);
 }
 if(!show)return <Button title="Leave a tip" onPress={()=>toggle(true)}/>;
 return <View style={{padding:14,borderWidth:1,borderColor:t.border,borderRadius:16,gap:10}}>
   <Text style={{fontSize:18,fontWeight:'700',color:t.text}}>{trip?'Tip your driver or host':'Wallet & withdrawals'}</Text>
   {data?.enabled===false?<Text style={{color:t.sub}}>Live payments are off in this build. No deposits, tips or withdrawals will be processed.</Text>:
    data?.open?<><Text style={{color:t.text}}>Pending {data.open.kind} · {rupees(Number(data.open.amount))}</Text>
      <Button title="Check payment status" disabled={busy} onPress={()=>void submit('check',0)}/></>:
    data?.enabled?<>{!trip&&<Text style={{color:t.text}}>Ride credit {rupees(data.balance)} · Withdrawable {rupees(data.available)}</Text>}
     <Text style={{color:t.sub}}>{trip?'100% goes to your driver or host.':'Ride credit is for bookings. Only released earnings and tips can be withdrawn.'}</Text>
     <TextInput accessibilityLabel="Amount in rupees" placeholder="₹ Amount" placeholderTextColor={t.sub} style={{color:t.text,borderWidth:1,borderColor:t.border,borderRadius:12,padding:14}} value={amount} keyboardType="number-pad" maxLength={5} onChangeText={type}/>
     <Button title={trip?'Send tip':'Add money'} disabled={busy||!paise||!!trip&&paise>100000} onPress={()=>confirm(trip?'tip':'deposit',paise)}/>
     {!trip&&<>{!data.verified&&<Text style={{color:t.sub}}>Bank verification required before withdrawal.</Text>}
       <Button title={'Withdraw '+rupees(data.available)} disabled={busy||!data.verified||data.available<100} onPress={()=>confirm('withdraw',data.available)}/></>}
    </>:!error&&<Text style={{color:t.sub}}>Checking balance…</Text>}
    {!!error&&<Text style={{color:t.text}} accessibilityRole="alert">{error}</Text>}
    {!data?.open&&data?.enabled!==false&&<Button title="Refresh" disabled={busy} onPress={()=>{fail('');void refresh()}}/>}
    {!!trip&&<Button title="Close" disabled={busy} onPress={()=>toggle(false)}/>}
 </View>
}
