import React,{useEffect,useState} from 'react';
import {ScrollView,Text,View,TextInput} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {api} from './api/client';
import {Button,Choice} from './components/Controls';
import {Mode,modes} from './TrialOptions';
import {useTheme} from './theme';
import {useAuth} from './auth/AuthContext';

export type Profile={name:string;city:string;vehicle:Mode;model:string;colour:string;plate:string};
type RecordData={profile:Profile|null;last4:string;simulated:boolean};
const path='/instant/driver-profile';
const initial:Profile={name:'',city:'Chandigarh',vehicle:'Cab',model:'',colour:'',plate:'DEMO-01'};
export function DriverHome({children}:{children:(profile:Profile,edit:()=>void,simulated:boolean)=>React.ReactNode}){
  const t=useTheme(),{signOut}=useAuth();
  const [data,load]=useState<RecordData>(),[form,set]=useState(initial);
  const [step,show]=useState(-1),[retry,again]=useState(0);
  const [error,report]=useState(''),[busy,wait]=useState(false),[confirm,check]=useState(false);
  useEffect(()=>{
    let alive=true;
    api<RecordData>(path).then(r=>{
      if(!alive)return;
      load(r);set(r.profile??initial);show(r.profile?-1:0);
    }).catch(e=>{if(alive)report(e.message);});
    return ()=>{alive=false;};
  },[retry]);
  const label={color:t.text,fontSize:16};
  function field(key:Exclude<keyof Profile,'vehicle'>,title:string,hint:string){
    return <View style={{gap:6}}>
      <Text style={label}>{title}</Text>
      <TextInput accessibilityLabel={title} style={{...label,padding:14,borderRadius:12,borderWidth:1,borderColor:t.border,backgroundColor:t.surface}}
        maxLength={key==='plate'?13:48} placeholder={hint} placeholderTextColor={t.sub} value={form[key]}
        onChangeText={v=>set({...form,[key]:key==='plate'?v.toUpperCase():v})}/>
    </View>;
  }
  async function next(){
    report('');
    const fields=step===0?[form.name,form.city]:[form.model,form.colour,form.plate];
    if(fields.some(x=>x.trim().length<2))return report('Fill in each field with at least two characters.');
    if(step===1&&!/^DEMO-[A-Z0-9]{1,8}$/.test(form.plate))return report('Use a fictional plate like DEMO-01.');
    if(step<2)return show(step+1);
    wait(true);
    try{
      const r=await api<RecordData>(path,{method:'POST',body:{...form,simulateDocuments:confirm}});
      load(r);show(-1);
    }catch(e){report((e as Error).message);}finally{wait(false);}
  }
  return <SafeAreaView style={{flex:1,backgroundColor:t.bg}}>
    <ScrollView key={step} keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:16,gap:16}}>
      {step<0&&data?.profile?children(data.profile,()=>{set(data.profile!);check(false);show(0);},data.simulated):<>
        <Text style={{color:t.primary,fontSize:19,fontWeight:'800'}}>MoveOn Driver</Text>
        {data?<><View style={{flexDirection:'row',gap:6}}>{[0,1,2].map(i=><View key={i} style={{flex:1,height:5,borderRadius:4,backgroundColor:i<=step?t.primary:t.border}}/>)}</View>
          <Text style={{color:t.success}}>Phone verified •••• {data.last4}    /    Step {step+1} of 3</Text>
          <Text style={{color:t.text,fontSize:29,fontWeight:'800'}}>{['About you','Your vehicle','Review your details'][step]}</Text>
          <Text style={{color:t.sub}}>Preview only. Use fictional details. No real documents or payments.</Text>
          {step===0?<>{field('name','Driver name','Alex Singh')}{field('city','Driving city','Chandigarh')}</>:step===1?<>
            <View style={{flexDirection:'row',gap:8}}>{modes.map(m=><Choice key={m} text={m} on={form.vehicle===m} press={()=>set({...form,vehicle:m})}/>)}</View>
            {field('model','Make and model','Maruti Dzire')}{field('colour','Colour','White')}{field('plate','Test registration','DEMO-01')}
          </>:<>
            <View style={{backgroundColor:t.surface,padding:20,gap:10,borderRadius:16}}>
              <Text style={{...label,fontWeight:'700'}}>{form.name} · {form.city}</Text>
              <Text style={label}>{form.vehicle} · {form.colour} {form.model}</Text>
              <Text style={label}>{form.plate}</Text>
            </View>
            <Choice text="Simulate licence, RC and insurance" on={confirm} press={()=>check(!confirm)}/>
            <Text style={{color:t.sub}}>This does not approve you for commercial trips.</Text>
          </>}
        </>:!error&&<Text style={label}>Opening your driver profile…</Text>}
        {!!error&&<Text accessibilityRole="alert" style={{color:t.danger}}>{error}</Text>}
        {data?<><Button disabled={busy||step===2&&!confirm} title={step===2?'Save and start driving':'Continue'} onPress={next}/>
          {(step>0||data.profile)&&<Button disabled={busy} title={step?'Back':'Cancel'} onPress={()=>{report('');show(step-1);}}/>}</>:!!error&&<Button title="Retry" onPress={()=>{report('');again(retry+1);}}/>}
        {(!!error||!data?.profile)&&<Button title="Sign out" disabled={busy} onPress={signOut}/>}
      </>}
    </ScrollView>
  </SafeAreaView>;
}
