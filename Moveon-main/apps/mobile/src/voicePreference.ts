import * as Store from 'expo-secure-store';
import {Platform} from 'react-native';
const key='moveon.voice.enabled';
export async function readVoice(){
  const value=Platform.OS==='web'?localStorage.getItem(key):await Store.getItemAsync(key);
  return value!=='off';
}
export async function saveVoice(on:boolean){
  const value=on?'on':'off';
  if(Platform.OS==='web')localStorage.setItem(key,value);
  else await Store.setItemAsync(key,value);
}
