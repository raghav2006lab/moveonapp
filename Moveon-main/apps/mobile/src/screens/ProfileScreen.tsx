import {readVoice,saveVoice} from '../voicePreference';
import {Switch} from 'react-native';
import {Contacts} from '../components/Updates';
import React, { useState, useContext } from 'react';
import { Alert, Linking, ScrollView, View, Text, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthContext';
import { useTheme, Preview, useAppearance, modes } from '../theme';
import { Shortcut, Choice, Button } from '../components/Controls';
import { PersonalInfo, Vehicles } from '../components/RideSetup';
import { TripOverview } from '../components/TripOverview';
import { Community } from '../components/Community';
import { api } from '../api/client';
import { rupees } from '../format';
import { useFocusEffect } from '@react-navigation/native';

function Account() {
  const t = useTheme();
  const [wallet, balance] = useState('Loading…'),
    [docs, status] = useState('Loading…');
  useFocusEffect(
    React.useCallback(() => {
      let live = true;
      api<{ available: number }>('/wallet')
        .then((r) => {
          if (live) balance(rupees(r.available));
        })
        .catch(() => {
          if (live) balance('Unavailable');
        });
      api<{ documents: { doc_type: string; status: string }[] }>('/verification/status')
        .then((r) => {
          if (live)
            status(
              r.documents
                .map((d) => d.doc_type.replaceAll('_', ' ') + ' · ' + d.status.replaceAll('_', ' '))
                .join('\n') || 'No documents submitted',
            );
        })
        .catch(() => {
          if (live) status('Unavailable');
        });
      return () => {
        live = false;
      };
    }, []),
  );
  return (
    <View style={{ backgroundColor: t.surface, borderRadius: 14, padding: 16, gap: 8 }}>
      <Text style={{ color: t.text }}>Cashback balance · {wallet}</Text>
      <Text style={{ color: t.sub, lineHeight: 22 }}>{docs}</Text>
    </View>
  );
}
export function ProfileScreen() {
  const t = useTheme(),
    insets = useSafeAreaInsets(),
    preview = useContext(Preview);
  const {status, signOut}=useAuth(); const configured=status==='signedIn';
  const [voice,setVoice]=useState<boolean>();
  const [saving,setSaving]=useState(false);
  React.useEffect(()=>{readVoice().then(setVoice).catch(()=>Alert.alert('Voice preferences unavailable'))},[]);
  async function toggleVoice(value:boolean){
    setSaving(true);
    try {await saveVoice(value);setVoice(value)}
    catch {Alert.alert('Could not save voice preference')}
    finally {setSaving(false)}
  }
  const { mode, change } = useAppearance();
  const [vehicleKind,choose]=useState('CAR_POOL');
  const [section, toggle] = useState('');
  function group(title: string, icon: React.ComponentProps<typeof Shortcut>['icon'], content: React.ReactNode) {
    const sectionId = icon;
    const expanded = section === sectionId;
    return (
      <View style={{ gap: 8 }}>
        <Shortcut
          title={title}
          icon={icon}
          expanded={expanded}
          press={() => toggle(expanded ? '' : sectionId)}
        />
        {expanded && content}
      </View>
    );
  }
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: insets.top + 14, paddingBottom: 40, gap: 12 }}
    >
      <Text style={{ fontSize: 27, fontWeight: '800', color: t.text }}>Profile</Text>
      {configured ? (
        <>
          <Text style={{color:t.sub}}>Manage your account and driver details below.</Text>
        </>
      ) : (
        <Text style={{ color: t.sub }}>Browsing as a guest. Personal details and vehicles are available after signing in to book or publish.</Text>
      )}
      <Text style={{ fontWeight: '800', color: t.text, fontSize: 20, marginTop: 10 }}>Settings</Text>
      <View style={{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:10}}>
        <View style={{flex:1}}><Text style={{color:t.text,fontSize:17,fontWeight:'700'}}>Voice / Microphone</Text>
        <Text style={{color:t.sub}}>Allow voice input on this device. Tap the mic in Talk with AI to grant permission.</Text></View>
        <Switch accessibilityLabel="Voice input" value={!!voice} disabled={saving||voice===undefined} onValueChange={toggleVoice}/>
      </View>
      {configured && group('Personal details','user',<PersonalInfo ready={()=>{}}/>)}
      {configured && group('Emergency contacts','phone',<Contacts/>)}
      {configured && group('Vehicles & documents','truck',<View style={{gap:10}}>
        <Text style={{color:t.sub}}>Choose your vehicle category. Add the registration first, then complete the details, photos and licence.</Text>
        {preview && <Text style={{color:t.sub}}>Test mode · Use sample photos only. The test driver has a simulated licence.</Text>}
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
          {Object.entries({CAR_POOL:'Private car',TAXI:'Taxi / Auto',BIKE_POOL:'Bike'}).map(([key,text])=>
            <Choice key={key} text={text} on={vehicleKind===key} press={()=>choose(key)}/>)}
        </View>
        <Vehicles key={vehicleKind} cat={vehicleKind}/>
      </View>)}
      {configured && <TripOverview/>}
      {group(
        'Appearance · ' + mode,
        'sun',
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {modes.map((v) => (
            <Choice key={v} text={v} on={mode === v} press={() => change(v)} />
          ))}
        </View>,
      )}
      {configured && group('Saved routes, reviews & alerts', 'heart', <Community />)}
      {configured && !preview && group('Verification & cashback', 'shield', <Account />)}
      {group(
        'Location & permissions',
        'map-pin',
        <View style={{ padding: 14, gap: 10, backgroundColor: t.surface, borderRadius: 14 }}>
          <Text style={{ color: t.sub, lineHeight: 21 }}>
            Choose a pickup manually or use GPS. Drivers need location access while using MoveOn to publish.
            Live sharing starts only when you turn it on in Published rides.
          </Text>
          <Button
            title="Open phone settings"
            onPress={() =>
              Linking.openSettings().catch(() =>
                Alert.alert('Open Settings on your phone to change app permissions.'),
              )
            }
          />
        </View>,
      )}
      {configured && (
        <Pressable
          accessibilityRole="button"
          style={{ minHeight: 48, justifyContent: 'center', alignItems: 'center' }}
          onPress={() =>
            Alert.alert('Sign out of MoveOn?', 'You’ll need a new code to sign in.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
            ])
          }
        >
          <Text style={{ color: t.danger, fontWeight: '700' }}>Sign out</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}
