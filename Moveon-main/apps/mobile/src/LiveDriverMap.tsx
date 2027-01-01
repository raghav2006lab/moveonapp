import React,{useEffect,useMemo,useRef} from 'react';
import {View} from 'react-native';
import {WebView} from 'react-native-webview';
import {API_URL} from './config';

type Point={lat:number;lng:number};
export function LiveDriverMap({position,target}:{position?:Point;target?:Point}){
  const ref=useRef<WebView<{}>>(null);
  const baseUrl=API_URL+'/map/';
  const source=useMemo(()=>({baseUrl,html:`<!doctype html>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <link rel="stylesheet" href="leaflet.css">
    <style>body,html,#m{height:100%;margin:0}</style><div id="m"></div>
    <script src="leaflet.js"></script><script>
    const map=L.map('m').setView([30.741,76.779],12);
    L.tileLayer('tiles/{z}/{x}/{y}',{maxZoom:19,attribution:'© Mapbox © OpenStreetMap'}).addTo(map);
    let car,goal;
    function move(a,b){
      if(!car){
        car=L.circleMarker(a,{radius:9,color:'#155FBC',fillOpacity:1}).addTo(map).bindTooltip('Driver',{permanent:true});
      }
      car.setLatLng(a);
      if(!b){if(goal){goal.remove();goal=null}map.setView(a,15);return;}
      if(!goal){
        goal=L.circleMarker(b,{radius:7,color:'#128450',fillOpacity:1}).addTo(map).bindTooltip('Stop',{permanent:true});
      }
      goal.setLatLng(b);
      map.fitBounds([a,b],{padding:[55,40],maxZoom:16});
    }
    </script>`}),[baseUrl]);
  const lat=position?.lat,lng=position?.lng;
  const update=React.useCallback(()=>{
    if(![lat,lng].every(Number.isFinite))return;
    const goal=target&&[target.lat,target.lng].every(Number.isFinite)?[target.lat,target.lng]:null;
    ref.current?.injectJavaScript('window.move && move('+JSON.stringify([lat,lng])+','+JSON.stringify(goal)+');true;');
  },[lat,lng,target?.lat,target?.lng]);
  useEffect(update,[update]);
  return <View style={{height:310,overflow:'hidden',borderRadius:16}}>
    <WebView<{}> ref={ref} source={source} onLoadEnd={update} scrollEnabled={false}
      originWhitelist={['*']} onShouldStartLoadWithRequest={r=>r.url==='about:blank'||r.url===baseUrl}/>
  </View>;
}
