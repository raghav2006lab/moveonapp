import React,{useState} from 'react';
import {Alert,Text,View} from 'react-native';
import {useTheme} from './theme';
import {Button} from './components/Controls';

export type Ledger={
  digital?:number;count:number; gross:number; fees:number; due:number; planCost:number; percent:number;
  pass?:{name:string;until:number};
  passes:Record<string,{days:number;cost:number}>;
  history:{at:number;label:string;amount:number;fee:number;reference?:string}[];
};
const money=(p:number)=>'₹'+(p/100).toFixed(2);
export function TrialEarnings({wallet:w,verified,busy,act}:{
  wallet:Ledger;verified:boolean;busy:boolean;act:(action:string,extra:object)=>void
}){
  const t=useTheme();
  const [open,toggle]=useState(false);
  const style={color:t.text,fontSize:15};
  function confirm(title:string,action:string,data:object){
    Alert.alert(title,'Simulation only. No money will move. Passes apply to rides accepted during the pass.',[
      {text:'Cancel',style:'cancel'},{text:'Confirm test',onPress:()=>act(action,data)}
    ]);
  }
  return <View style={{backgroundColor:t.surface,padding:16,borderRadius:18,gap:10}}>
    <Text style={style}>{verified?'Test licence and vehicle verified':'Licence or vehicle verification required'}</Text>
    <Text style={style}>Net test earnings · {w.count} rides</Text>
    <Text style={{color:t.primary,fontSize:30,fontWeight:'800'}}>{money(w.gross-w.fees-w.planCost)}</Text>
    <Text style={style}>Cash {money(w.gross-(w.digital||0))} · Sandbox {money(w.digital||0)} · Fees {money(w.fees)}</Text>
    <Text style={style}>Pass costs {money(w.planCost)} · Commission due {money(w.due)}</Text>
    {w.due>0 && <Button title="Simulate paying commission" disabled={busy}
      onPress={()=>confirm('Settle '+money(w.due)+'?', 'settle',{amount:w.due})}/>}
    <Text style={style}>{w.pass?'0% until '+new Date(w.pass.until).toLocaleString():w.percent+'% standard commission'}</Text>
    <Button title={open?'Hide wallet':'Passes and transactions'} onPress={()=>toggle(!open)}/>
    {open && <>
      {!w.pass && Object.entries(w.passes).map(([plan,p])=>
        <Button key={plan} disabled={busy||!verified} title={p.days+' days · '+money(p.cost)+' · 0%'}
          onPress={()=>confirm('Try '+p.days+' days for '+money(p.cost)+'?', 'pass',{plan})}/>)}
      <Text style={{...style,fontWeight:'700'}}>Recent activity · last 30</Text>
      {!w.history.length && <Text style={style}>No transactions yet</Text>}
      {w.history.map((e,i)=><View key={i}>
        <Text style={style}>{e.label} · {money(e.amount)}{e.fee?' · Fee '+money(e.fee):''}</Text>
        <Text style={{color:t.sub}}>{new Date(e.at).toLocaleString()} {e.reference?.slice(0,8)}</Text>
      </View>)}
    </>}
  </View>;
}
