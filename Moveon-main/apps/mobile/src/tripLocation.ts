import * as Tasks from 'expo-task-manager';
import * as Location from 'expo-location';
import * as Secure from 'expo-secure-store';
import {AppState} from 'react-native';
import {API_URL} from './config';

const name='moveon-trip-gps';
const key='moveon_trip_gps';
const driver=process.env.EXPO_PUBLIC_APP_VARIANT==='driver';

export async function stopGPS(){
  if(!driver)return;
  await Secure.deleteItemAsync(key);
  if(await Location.hasStartedLocationUpdatesAsync(name))
    await Location.stopLocationUpdatesAsync(name);
}

export async function gpsEnabled(id:string){
  const saved=await Secure.getItemAsync(key);
  return !!saved && JSON.parse(saved).id===id && await Location.hasStartedLocationUpdatesAsync(name);
}

if(driver) Tasks.defineTask<{locations:Location.LocationObject[]}>(name,async ({data,error})=>{
  const saved=await Secure.getItemAsync(key);
  const token=await Secure.getItemAsync('moveon_token');
  if(error||!saved||!token)return stopGPS();
  const {id,vehicle,until}=JSON.parse(saved);
  if(Date.now()>=until)return stopGPS();
  const fix=data?.locations?.[data.locations.length-1];
  if(!fix || Date.now()-fix.timestamp>20000 || AppState.currentState==='active')return;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try{
    if(await Secure.getItemAsync(key)!==saved)return;
    const result=await fetch(API_URL+'/instant',{
      method:'POST',signal:controller.signal,
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({role:'driver',action:'location',id,vehicle,background:true,
        position:{lat:fix.coords.latitude,lng:fix.coords.longitude}})
    });
    if([400,401,403,404].includes(result.status) && await Secure.getItemAsync(key)===saved)
      await stopGPS();
  }catch{ /* Retry on the next fresh fix, never queue location history. */ }
  finally{clearTimeout(timer);}
});

export async function startGPS(id:string,vehicle:string){
  if(!driver || !API_URL.startsWith('https://') || !(await Tasks.isAvailableAsync()))
    throw Error('Background GPS needs a driver build with a secure API.');
  if(!(await Location.requestForegroundPermissionsAsync()).granted ||
    !(await Location.requestBackgroundPermissionsAsync()).granted)
    throw Error('Background permission was not granted. Foreground tracking remains available.');
  await stopGPS();
  await Secure.setItemAsync(key,JSON.stringify({id,vehicle,until:Date.now()+4*3600000}));
  try{
    await Location.startLocationUpdatesAsync(name,{
      accuracy:Location.Accuracy.Balanced,timeInterval:10000,distanceInterval:10,
      showsBackgroundLocationIndicator:true,activityType:Location.ActivityType.AutomotiveNavigation,
      foregroundService:{notificationTitle:'MoveOn Driver · Test ride',notificationBody:'Sharing trip GPS until you stop or end the ride.',killServiceOnDestroy:true}
    });
  }catch(e){await stopGPS();throw e;}
}
