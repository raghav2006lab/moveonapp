import React,{useState} from 'react';
import {ScrollView,Text} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {PersonalInfo,Vehicles} from './components/RideSetup';
import {Button} from './components/Controls';
import {useAuth} from './auth/AuthContext';
import {useTheme} from './theme';

const Stack=createNativeStackNavigator();
function Application(){
  const t=useTheme();
  const {signOut}=useAuth();
  const [ready,mark]=useState(false);
  return <SafeAreaView style={{flex:1,backgroundColor:t.bg}}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:14,padding:18}}>
      <Text style={{fontSize:24,fontWeight:'800',color:t.primary}}>Commercial driver application</Text>
      <Text style={{color:t.text}}>Complete your profile, then register a commercial vehicle and submit documents for staff review. Approval does not enable instant dispatch yet.</Text>
      <PersonalInfo ready={mark}/>
      {ready && <Vehicles cat="TAXI"/>}
      <Button title="Sign out" onPress={signOut}/>
    </ScrollView>
  </SafeAreaView>;
}
export function DriverOnboarding(){
  return <NavigationContainer>
    <Stack.Navigator screenOptions={{headerShown:false}}>
      <Stack.Screen name="Application" component={Application}/>
    </Stack.Navigator>
  </NavigationContainer>;
}
