import {useAuth} from '../auth/AuthContext';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { api } from '../api/client';
import { useTheme } from '../theme';


type Thread = { id:string; bookingId:string; kind:string; otherName:string; lastMessage:string|null; unread:number };
export const RideInbox = createContext<Thread[]>([]);

export function InboxProvider({children}:React.PropsWithChildren) {
  const {status}=useAuth(); const guest=status!=='signedIn';
  const [threads,setThreads]=useState<Thread[]>([]);
  useEffect(()=>{
    if(guest)return;
    let active=true, running=false;
    let timer:ReturnType<typeof setTimeout>;
    async function refresh(){
      clearTimeout(timer);
      if(!active || running || AppState.currentState!=='active') return;
      running=true;
      try {
        const inbox=await api<Thread[]>('/chats');
        if(active) setThreads(inbox.filter(c=>c.kind==='BOOKING' && c.bookingId && c.lastMessage));
      } catch { /* Keep the last inbox during transient network failures. */ }
      finally {
        running=false;
        if(active && AppState.currentState==='active') timer=setTimeout(refresh,8000);
      }
    }
    const sub=AppState.addEventListener('change',()=>void refresh());
    void refresh();
    return ()=>{ active=false; clearTimeout(timer); sub.remove(); };
  },[guest]);
  return <RideInbox.Provider value={threads}>{children}</RideInbox.Provider>;
}

export function RideMessages(){
  const threads=useContext(RideInbox);
  const nav=useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const t=useTheme();
  if(!threads.length) return <Text style={{color:t.sub}}>No messages yet. Open a confirmed booking to start a chat.</Text>;
  return <View style={{gap:8}}>
    <Text style={{fontSize:18,fontWeight:'700',color:t.text}}>Ride messages</Text>
    {threads.map(c=><View key={c.id}>
      <Pressable accessibilityRole="button"
        onPress={()=>nav.navigate('Chat',{bookingId:c.bookingId})}
        style={{backgroundColor:t.surface,padding:14,borderRadius:12,gap:5}}>
        <Text style={{color:t.text,fontWeight:'700'}}>{c.otherName} · {c.bookingId.slice(-6)}</Text>
        <Text numberOfLines={1} style={{color:t.sub}}>{c.lastMessage}</Text>
        <Text style={{color:t.primary,fontWeight:'700'}}>{(c.unread?c.unread+' unread · ':'')+'Open chat'}</Text>
      </Pressable>
    </View>)}
  </View>;
}
