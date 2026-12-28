import React, {useCallback,useRef,useState} from 'react';
import {ActivityIndicator, AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useHeaderHeight} from '@react-navigation/elements';
import {api,ApiError} from '../api/client';
import type {RootStackParamList} from '../navigation/types';
import {formatDeparture} from '../format';
import {useTheme,palette} from '../theme';
import {mergeMessages,Message} from '../chat';

export function ChatScreen({route}:NativeStackScreenProps<RootStackParamList,'Chat'>){
  const {bookingId}=route.params;
  const t=useTheme(), bottom=useSafeAreaInsets().bottom, header=useHeaderHeight();
  const [seen,setSeen]=useState(0);
  const checked=useRef(0);
  const [chat,setChat]=useState('');
  const [rows,setRows]=useState<Message[]>([]);
  const [draft,setDraft]=useState('');
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [older,setOlder]=useState(false);
  const [error,setError]=useState('');
  const [failure,setFailure]=useState('');
  const read=useRef(0), retry=useRef({text:'',clientId:''}), sending=useRef(false);
  const list=useRef<FlatList<Message>>(null);
  const atBottom=useRef(true);
  const thread=useRef('');
  const latest=useRef(0);
  useFocusEffect(useCallback(()=>{
    let live=true, running=false;
    let timer:ReturnType<typeof setTimeout>;
    async function poll(){
      clearTimeout(timer);
      if(!live || running || AppState.currentState!=='active')return;
      running=true;
      try{
        if(!thread.current){
          const result=await api<{conversationId:string}>('/chats/bookings/'+bookingId,{method:'POST'});
          if(!live)return;
          thread.current=result.conversationId;
          setChat(thread.current);
        }
        const base='/chats/'+thread.current;
        const batch=await api<Message[]>(base+'/messages'+(latest.current?'?after='+latest.current:''));
        if(!live)return;
        if(Date.now()-checked.current>8000){
          checked.current=Date.now();
          api<{seenThrough:number}>(base+'/receipt').then(r=>{if(live)setSeen(r.seenThrough)}).catch(()=>{});
        }
        if(!latest.current)setOlder(batch.length===50);
        if(batch.length){
          latest.current=batch[batch.length-1].id;
          setRows(old=>mergeMessages(old,batch));
        }
        setLoading(false);setError('');
        if(latest.current>read.current && atBottom.current && AppState.currentState==='active'){
          const upTo=latest.current;
          await api(base+'/read',{method:'POST',body:{upTo}});
          read.current=upTo;
        }
      }catch(e){
        if(live){setError(e instanceof ApiError?e.message:'Reconnecting…');setLoading(false);}
      }finally{
        running=false;
        if(live && AppState.currentState==='active')timer=setTimeout(poll,3000);
      }
    }
    const sub=AppState.addEventListener('change',()=>void poll());
    void poll();
    return ()=>{live=false;clearTimeout(timer);sub.remove();};
  },[bookingId]));
  async function send(){
    const text=draft.trim();
    if(sending.current||!text||!chat)return;
    sending.current=true;setBusy(true);setFailure('');
    if(retry.current.text!==text)retry.current={text,clientId:Date.now()+'-'+Math.random().toString(36).slice(2)};
    try{
      const saved=await api<{id:number;createdAt:string}>('/chats/'+chat+'/messages',{method:'POST',body:retry.current});
      setRows(old=>mergeMessages(old,[{...saved,mine:true,body:text}]));
      setDraft('');retry.current={text:'',clientId:''};
      list.current?.scrollToOffset({offset:0});
    }catch(e){setFailure(e instanceof ApiError?e.message:'Could not send. Tap Send to retry.');}
    finally{sending.current=false;setBusy(false);}
  }
  async function earlier(){
    if(!rows.length||!chat)return;
    setOlder(false);
    try{
      const batch=await api<Message[]>('/chats/'+chat+'/messages?before='+rows[rows.length-1].id);
      setRows(old=>mergeMessages(old,batch));setOlder(batch.length===50);
    }catch{setOlder(true);setFailure('Could not load earlier messages. Try again.');}
  }
  return <KeyboardAvoidingView style={{flex:1,backgroundColor:t.bg}} behavior={Platform.OS==='ios'?'padding':undefined} keyboardVerticalOffset={header}>
    <Text style={{textAlign:'center',color:t.sub,padding:10}}>Booking · {bookingId.slice(-6)} · {error||'Ride chat'}</Text>
    {loading && <ActivityIndicator color={t.primary}/>}
    {!loading&&!error&&!rows.length&&<Text style={{color:t.sub,textAlign:'center',padding:24}}>Send a message to coordinate pickup.</Text>}
    <FlatList inverted ref={list} data={rows} keyExtractor={m=>String(m.id)} contentContainerStyle={{padding:16,gap:10}}
      onScroll={e=>{atBottom.current=e.nativeEvent.contentOffset.y<40;}} scrollEventThrottle={100}
      keyboardShouldPersistTaps="handled"
      ListFooterComponent={older?<Pressable onPress={earlier} style={{padding:14}}><Text style={{color:t.primary,textAlign:'center'}}>Load earlier messages</Text></Pressable>:null}
      renderItem={({item:m})=><View style={{alignSelf:m.mine?'flex-end':'flex-start',backgroundColor:m.mine?palette.deepIndigo:t.surface,maxWidth:'84%',borderRadius:18,padding:13,gap:6}}>
        <Text selectable style={{color:m.mine?'white':t.text,fontSize:16}}>{m.body}</Text>
        <Text style={{color:m.mine?'#E1F4FF':t.sub,fontSize:11}}>{formatDeparture(m.createdAt)}{m.mine?(m.id<=seen?' · Seen':' · Sent'):''}</Text>
      </View>}/>
    {!!failure&&<Text accessibilityLiveRegion="polite" style={{color:t.text,padding:10}}>{failure}</Text>}
    <View style={{backgroundColor:t.surface,flexDirection:'row',alignItems:'center',padding:12,gap:8,paddingBottom:Math.max(12,bottom)}}>
      <TextInput accessibilityLabel="Message" multiline maxLength={1000} editable={!busy} placeholder="Write a message" placeholderTextColor={t.sub}
        style={{color:t.text,flex:1,borderRadius:20,paddingHorizontal:16,paddingVertical:12,backgroundColor:t.bg,maxHeight:120}} value={draft} onChangeText={v=>{setDraft(v);setFailure('');}}/>
      <Pressable accessibilityRole="button" disabled={!chat||!draft.trim()||busy} onPress={send}
        style={{padding:14,borderRadius:18,backgroundColor:palette.deepIndigo,opacity:chat&&draft.trim()&&!busy?1:0.55}}>
        <Text style={{color:'#fff',fontWeight:'700'}}>{busy?'Sending…':'Send'}</Text>
      </Pressable>
    </View>
  </KeyboardAvoidingView>;
}
