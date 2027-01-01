import { JourneySearch } from '../components/JourneySearch';
import { useAuth } from '../auth/AuthContext';
import { type Service } from '../rideChoices';
import { Dispatch } from '../Dispatch';

import { Updates } from '../components/Updates';
import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommonActions, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Feather from '@expo/vector-icons/Feather';
import { useTheme } from '../theme';

import { Choice, Shortcut } from '../components/Controls';
import type { RootStackParamList } from '../navigation/types';
import { useTripsTab } from '../components/TripOverview';
import { API_CONFIGURED } from '../config';

export function HomeScreen() {
  const t = useTheme(),
    insets = useSafeAreaInsets(),
    open = useTripsTab();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { session } = useAuth();
  const [service, choose] = useState<Service>('Instant rides');

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{
        paddingTop: insets.top + 14,
        paddingHorizontal: 16,
        paddingBottom: 32,
        gap: 15,
      }}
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
      {!API_CONFIGURED && (
        <Text style={{ color: t.danger }}>Offline demo · Connect to the API to search.</Text>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['Instant rides', 'Carpool', 'Office commute', 'Bus'] as Service[]).map((v, i) => (
          <Pressable
            key={v}
            accessibilityRole="tab"
            accessibilityState={{ selected: service === v }}
            onPress={() => choose(v)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              width: '48%',
              borderRadius: 16,
              minHeight: 54,
              padding: 6,
              backgroundColor: service === v ? t.primary : t.surface,
              borderWidth: 1,
              borderColor: service === v ? t.primary : t.border,
            }}
          >
            <Feather
              name={(['navigation', 'users', 'briefcase', 'map'] as const)[i]}
              size={18}
              color={service === v ? 'white' : t.primary}
            />
            <Text style={{ fontWeight: '700', flexShrink: 1, color: service === v ? 'white' : t.text }}>
              {v}
            </Text>
          </Pressable>
        ))}
      </View>
      {service === 'Instant rides' || service === 'Parcel' ? (
        <>
          <Dispatch key={service} parcelMode={service === 'Parcel'} />
          <Choice
            text={service === 'Parcel' ? 'Back to instant rides' : 'Send a parcel'}
            on={false}
            press={() => choose(service === 'Parcel' ? 'Instant rides' : 'Parcel')}
          />
        </>
      ) : (
        <JourneySearch
          key={service + session}
          service={service}
          onSearch={(q) => nav.navigate('Results', q)}
        />
      )}
      <Updates />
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
