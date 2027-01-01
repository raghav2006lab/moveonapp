import React from 'react';
import {NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {DriverHome} from './DriverHome';
const Stack=createNativeStackNavigator();
function Application(){return <DriverHome full/>}
export function DriverOnboarding(){
  return <NavigationContainer>
    <Stack.Navigator screenOptions={{headerShown:false}}>
      <Stack.Screen name="Application" component={Application}/>
    </Stack.Navigator>
  </NavigationContainer>;
}

