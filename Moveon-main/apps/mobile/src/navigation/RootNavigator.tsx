import { ChatScreen } from '../screens/ChatScreen';
import { RideInbox } from '../components/RideInbox';
import { AssistantScreen } from '../screens/AssistantScreen';
import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {View} from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { HomeScreen } from '../screens/HomeScreen';
import { ExploreScreen } from '../screens/ExploreScreen';
import { PublishScreen } from '../screens/PublishScreen';
import { BookingsScreen } from '../screens/BookingsScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { ResultsScreen } from '../screens/ResultsScreen';
import { RideDetailScreen } from '../screens/RideDetailScreen';
import { BookingDetailScreen } from '../screens/BookingDetailScreen';
import { useTheme, palette } from '../theme';
import type { RootStackParamList } from './types';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator<RootStackParamList>();
const icons:Record<string,React.ComponentProps<typeof Feather>['name']>={Home:'home',Explore:'compass',Publish:'plus',Bookings:'calendar',Profile:'user'};
function Tabs() {
  const unread = React.useContext(RideInbox).reduce((total,c)=>total+c.unread,0);
  const t = useTheme();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarStyle: { backgroundColor: t.surface, borderTopColor: t.border, paddingTop: 3 },
        tabBarActiveTintColor: t.primary,
        tabBarInactiveTintColor: t.sub,
        tabBarHideOnKeyboard:true,
        tabBarIcon:({color,focused})=><View style={{paddingHorizontal:12,paddingVertical:3,borderRadius:14,backgroundColor:route.name==='Publish'?palette.deepIndigo:focused?t.soft:'transparent'}}><Feather name={icons[route.name]} color={route.name==='Publish'?'white':color} size={20}/></View>,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        tabBarAccessibilityLabel: route.name,
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Explore" component={ExploreScreen} />
      <Tab.Screen name="Publish" component={PublishScreen} />
      <Tab.Screen name="Bookings" component={BookingsScreen} options={{tabBarLabel:'My Rides',tabBarBadge:unread||undefined}} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const t = useTheme();
  return (
    <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: t.surface }, headerTintColor: t.text, headerTitleStyle: { fontWeight: '700' } }}>
      <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
      <Stack.Screen name="Chat" component={ChatScreen} options={{ title: 'Ride messages' }} />
      <Stack.Screen name="Assistant"  component={AssistantScreen} options={{ title: 'MoveOn Assistant' }} />
      <Stack.Screen name="Results" component={ResultsScreen} options={{ title: 'Available rides' }} />
      <Stack.Screen name="RideDetail" component={RideDetailScreen} options={{ title: 'Your ride' }} />
      <Stack.Screen name="BookingDetail" component={BookingDetailScreen} options={{ title: 'Booking' }} />
    </Stack.Navigator>
  );
}
