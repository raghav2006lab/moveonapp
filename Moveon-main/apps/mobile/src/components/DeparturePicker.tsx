import React, { useState } from 'react';
import { Modal, Platform, Pressable, Text, View, ScrollView } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { formatDeparture } from '../format';
import { useTheme } from '../theme';

type Mode = 'date' | 'time';
export function DeparturePicker({value, onChange}: {value: Date; onChange:(d:Date)=>void}) {
  const t=useTheme();
  const [mode,open]=useState<Mode>();
  const [draft,setDraft]=useState(value);
  const [day,time]=formatDeparture(value.toISOString()).split(' · ');
  const ios=Platform.OS==='ios';
  function commit(date:Date){
    const next=new Date(date);
    next.setUTCSeconds(0,0);
    onChange(next);
    open(undefined);
  }
  const picker=mode && <DateTimePicker key={mode} value={draft} mode={mode}
    timeZoneName="Asia/Kolkata"
    display={ios ? (mode==='date'?'inline':'spinner') : (mode==='date'?'calendar':'clock')}
    minimumDate={mode==='date'?new Date():undefined}
    maximumDate={mode==='date'?new Date(Date.now()+90*86400000):undefined}
    onChange={(e,date)=>{
      if(!date || e.type!=='set') return open(undefined);
      if(ios) setDraft(date); else commit(date);
    }}/>;
  return <View style={{gap:8}}>
    <Text style={{fontWeight:'700',color:t.text}}>Departure · India time (IST)</Text>
    <View style={{flexDirection:'row',gap:10}}>
      {(['date','time'] as const).map(kind=><Pressable key={kind} accessibilityRole="button"
        onPress={()=>{setDraft(value);open(kind);}}
        style={{flex:kind==='date'?1.4:1,borderRadius:16,borderWidth:1,borderColor:t.border,backgroundColor:t.surface,padding:14,gap:7}}>
        <Text style={{color:t.sub}}>{kind==='date'?'📅  Date':'🕒  Time'}</Text>
        <Text style={{fontSize:17,fontWeight:'700',color:t.primary}}>{kind==='date'?day:time}</Text>
      </Pressable>)}
    </View>
    {ios && mode ? <Modal visible animationType="slide" transparent onRequestClose={()=>open(undefined)}>
      <View style={{flex:1,justifyContent:'flex-end',backgroundColor:'#10264266'}}>
        <View style={{backgroundColor:t.surface,borderTopLeftRadius:24,borderTopRightRadius:24,padding:18,paddingBottom:34,maxHeight:'94%'}}>
          <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}>
            <Pressable onPress={()=>open(undefined)} hitSlop={10}><Text style={{color:t.sub}}>Cancel</Text></Pressable>
            <Text style={{fontSize:17,color:t.text,fontWeight:'700'}}>Choose {mode}</Text>
            <Pressable onPress={()=>commit(draft)} style={{paddingVertical:14}} hitSlop={10}><Text style={{color:t.primary,fontWeight:'700'}}>Done</Text></Pressable>
          </View>
          <ScrollView>{picker}</ScrollView>
        </View>
      </View>
    </Modal>:picker}
  </View>;
}
