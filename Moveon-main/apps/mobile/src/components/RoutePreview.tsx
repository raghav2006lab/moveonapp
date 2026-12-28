import React,{useState,useEffect} from 'react';
import {View,Text} from 'react-native';
import {WebView} from 'react-native-webview';
import {api} from '../api/client';
import {API_URL,API_CONFIGURED} from '../config';
import {Place} from '../places';
import {Button} from './Controls';
import {useTheme} from '../theme';

type Route={km:number;minutes:number;line:number[][]};
export function RoutePreview({points}:{points:Place[]}){
 const t=useTheme();
 const key=JSON.stringify(points.map(({lat,lng})=>({lat,lng})));
 const [result,set]=useState<Route|null>(),[busy,wait]=useState(false);
 const generation=React.useRef(0);
 useEffect(()=>{generation.current++;set(undefined);wait(false);return ()=>{generation.current++}},[key]);
 async function load(){
   const id=++generation.current;wait(true);
   try{const route=await api<Route>('/map/route',{method:'POST',body:{points:JSON.parse(key)}});
     if(id===generation.current)set(route);
   }catch{if(id===generation.current)set(null)}
   finally{if(id===generation.current)wait(false)}
 }
 if(!API_CONFIGURED)return null;
 if(!result)return <Button title={busy?'Finding route…':result===null?'Route unavailable · Retry':'Preview driving route'} disabled={busy} onPress={load}/>;
 const html=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="leaflet.css"><style>html,body,#m{height:100%;margin:0}</style><div id="m"></div><script src="leaflet.js"></script><script>
 const map=L.map('m');L.tileLayer('tiles/{z}/{x}/{y}',{minZoom:2,maxZoom:19,attribution:'© Mapbox © OpenStreetMap'}).addTo(map);
 const line=L.polyline(${JSON.stringify(result.line)},{color:'#155FBC',weight:5}).addTo(map);
 map.fitBounds(line.getBounds(),{padding:[24,24],maxZoom:17});
 ${key}.forEach((p,i)=>L.circleMarker([p.lat,p.lng],{radius:6,fillOpacity:1}).addTo(map).bindTooltip(String(i+1),{permanent:true}));
 </script>`;
 return <View style={{gap:8}}>
 <Text style={{color:t.text,fontWeight:'700'}}>{result.km} km · about {result.minutes} min by road</Text>
 <View style={{height:260,borderRadius:16,overflow:'hidden'}}><WebView source={{html,baseUrl:API_URL+'/map/'}} originWhitelist={['*']} scrollEnabled={false} onShouldStartLoadWithRequest={r=>r.url==='about:blank'||r.url===API_URL+'/map/'}/></View>
 <Button title="Hide route" onPress={()=>set(undefined)}/>
 </View>
}
