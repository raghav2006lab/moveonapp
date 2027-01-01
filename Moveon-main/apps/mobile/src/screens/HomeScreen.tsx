import {searches, type Service} from '../rideChoices';
import {Dispatch} from '../Dispatch';
import {Preview} from '../theme';
import {Updates} from '../components/Updates';
import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommonActions, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Feather from '@expo/vector-icons/Feather';
import { categoryMeta, CategoryKey, useTheme } from '../theme';
import { SearchCard } from '../components/SearchCard';
import { Choice, Shortcut } from '../components/Controls';
import type { RootStackParamList } from '../navigation/types';
import { useTripsTab } from '../components/TripOverview';
import { API_CONFIGURED } from '../config';

export function HomeScreen() {
  const t = useTheme(),
    insets = useSafeAreaInsets(),
    open = useTripsTab();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const trial=React.useContext(Preview);
  const [service,choose]=useState<Service>('Instant rides');
  const [category, select] = useState<CategoryKey>();
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 14, paddingHorizontal: 16, paddingBottom: 32, gap: 15 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ padding: 7, backgroundColor: '#155FBC', borderRadius: 12 }}>
          <Feather name="navigation" size={20} color="white" />
        </View>
        <Text style={{ fontWeight: '800', fontSize: 21, letterSpacing: -0.6, color: t.primary, flex: 1 }}>
          MoveOn
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open ride messages"
          onPress={() => open('Messages')}
          style={{
            width: 44,
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.surface,
            borderRadius: 22,
          }}
        >
          <Feather name="message-circle" size={21} color={t.primary} />
        </Pressable>
      </View>
      <Text style={{ color: t.text, fontSize: 29, fontWeight: '800', letterSpacing: -0.8 }}>Where to?</Text>
      {!API_CONFIGURED && <Text style={{ color: t.danger }}>Offline demo · Connect to the API to search.</Text>}
      {trial&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:7}}>
       {(['Instant rides','Carpool','Office commute','Bus'] as Service[]).map(s=><Choice key={s} text={s} on={service===s} press={()=>choose(s)}/>)}
      </View>}
      {trial&&(service==='Instant rides'||service==='Parcel')?<><Dispatch key={service} parcelMode={service==='Parcel'}/><Choice text={service==='Parcel'?'Back to instant rides':'Send a parcel'} on={false} press={()=>choose(service==='Parcel'?'Instant rides':'Parcel')}/></>:<>
      {trial&&<Text style={{color:t.text,fontSize:20,fontWeight:'700'}}>{service==='Bus'?'Find a bus':service==='Office commute'?'Find an office pool':'Find a carpool'}</Text>}
      {!trial&&<>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Choice text="All rides" on={!category} press={() => select(undefined)} />
        {(Object.keys(categoryMeta) as CategoryKey[]).map((c) => (
          <Choice
            key={c}
            text={categoryMeta[c].label}
            on={c === category}
            press={() => select(category === c ? undefined : c)}
          />
        ))}
      </ScrollView>
      </>}
      <SearchCard onSearch={(q) => nav.navigate('Results', { ...q, category:trial&&service in searches?searches[service as keyof typeof searches]:category })} />
      </>}
      <Updates/>
      <Pressable
        accessibilityRole="button"
        onPress={() => nav.navigate('Assistant')}
        style={{
          backgroundColor: t.soft,
          borderRadius: 20,
          padding: 16,
          flexDirection: 'row',
          gap: 12,
          alignItems: 'center',
        }}
      >
        <Text style={{ color: t.primary, fontSize: 26 }}>✦</Text>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ color: t.text, fontWeight: '700', fontSize: 17 }}>Ask MoveOn AI</Text>
          <Text style={{ color: t.sub, lineHeight: 20 }}>
            Describe your trip in English, Hindi or Hinglish.
          </Text>
        </View>
        <Feather name="arrow-right" size={20} color={t.primary} />
      </Pressable>
      <Shortcut
        title="Browse available rides"
        icon="compass"
        press={() => nav.dispatch(CommonActions.navigate('Explore'))}
      />
      <Shortcut
        title="Offer a ride"
        icon="plus-circle"
        press={() => nav.dispatch(CommonActions.navigate('Publish'))}
      />
    </ScrollView>
  );
}
