import {defaults, Pricing, Wallet, empty, manage, complete, passes} from './trial-wallet';
import { randomInt, randomUUID } from 'node:crypto';

type Point = {lat:number; lng:number};
type Stop = Point & {name:string};
type Trip = {
  fare?:number; percent?:number; declined?:string[]; assigned?:string; id:string; from:Stop; to:Stop; pin:string; attempts:number;
  phase:'waiting'|'accepted'|'riding'|'completed'|'cancelled'; until:number;
};
function point(p:any):Point {
  if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lng) ||
      Math.abs(p.lat)>90 || Math.abs(p.lng)>180) throw Error('Invalid coordinates');
  return {lat:p.lat,lng:p.lng};
}
function stop(p:any):Stop {
  if(typeof p?.name!=='string'|| !p.name.trim() || p.name.length>300) throw Error('Select a valid stop');
  return {...point(p),name:p.name.trim()};
}

type Fix = {position:Point; seen:number};
type State = {pricing?:Pricing; wallets?:Record<string,Wallet>; trip?:Trip; drivers?:Record<string,Fix>};

function km(a:Point,b:Point) {
  const r=Math.PI/180;
  const h=Math.sin((a.lat-b.lat)*r/2)**2+
    Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((a.lng-b.lng)*r/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
}

export class TrialDispatch {
  constructor(public state:State={}) {}

  run(driver:boolean, body:any, now=Date.now(), uid='test') {
    const action=body?.action;
    const rates=this.state.pricing??defaults;
    const wallet=driver ? ((this.state.wallets??={})[uid]??=empty()) : undefined;
    const quote=(a:Point,b:Point)=>Math.max(rates.minimum,Math.round(rates.base+km(a,b)*1.25*rates.perKm));
    const drivers=this.state.drivers??={};
    for(const [id,fix] of Object.entries(drivers))
      if(now-fix.seen>=30000) delete drivers[id];
    if(this.state.trip && this.state.trip.until<=now) delete this.state.trip;
    const trip=this.state.trip;
    const nearest=(pickup:Point)=>Object.keys(drivers)
      .map(id=>({id,d:km(drivers[id].position,pickup)}))
      .filter(x=>x.d<=5 && !this.state.trip?.declined?.includes(x.id)).sort((a,b)=>a.d-b.d||a.id.localeCompare(b.id))[0]?.id;
    const eligible=trip && (trip.assigned??nearest(trip.from))===uid;
    const active=trip && !['completed','cancelled'].includes(trip.phase);
    const reject=()=>{throw Error('Ride changed or action unavailable. Refresh and try again.')};
    if(wallet && (action==='pass'||action==='settle')) {
      manage(wallet,body,now);
    } else if(action==='status') {
      // Read only
    } else if(driver && action==='location') {
      drivers[uid]={position:point(body.position),seen:now};
    } else if(driver && action==='offline' && (!active || trip.phase==='waiting')) {
      delete drivers[uid];
    } else if(!driver && action==='request' && !active) {
      const from=stop(body.from),to=stop(body.to);
      if(from.lat===to.lat && from.lng===to.lng) throw Error('Choose a different destination');
      this.state.trip={id:randomUUID(),from,to,fare:quote(from,to),percent:rates.percent,phase:'waiting',until:now+120000,
        attempts:0,pin:String(randomInt(1000,10000))};
    } else if(trip && active && trip.id===body?.id && (!driver || eligible)) {
      if(action==='cancel' && trip.phase!=='riding' && (!driver || trip.phase==='accepted' || drivers[uid])) {
        if(driver && trip.phase==='waiting') (trip.declined??=[]).push(uid);
        else {
          trip.phase='cancelled';
          trip.until=now+60000;
        }
      } else if(driver && action==='accept' && trip.phase==='waiting' && drivers[uid]) {
        trip.assigned=uid;
        if(wallet?.pass && wallet.pass.until>now) trip.percent=0;
        else trip.percent??=rates.percent;
        trip.phase='accepted';
        trip.until=now+3600000;
      } else if(driver && action==='start' && trip.phase==='accepted' && drivers[uid]) {
        if(body.pin!==trip.pin) {
          if(++trip.attempts>=5) { trip.phase='cancelled'; trip.until=now+60000; }
          throw Error('Incorrect PIN. Attempts left: '+(5-trip.attempts));
        }
        trip.phase='riding';
        trip.until=now+14400000;
      } else if(driver && action==='finish' && trip.phase==='riding') {
        complete(wallet!,trip.id,100*(trip.fare??quote(trip.from,trip.to)),trip.percent??rates.percent,now);
        trip.phase='completed';
        trip.until=now+60000;
      } else reject();
    } else reject();

    const t=this.state.trip;
    const matched=t && (t.phase==='accepted'||t.phase==='riding');
    const selected=t && (t.assigned??nearest(t.from));
    const position=matched && selected ? drivers[selected]?.position : undefined;
    const target=t?.phase==='riding'?t.to:t?.from;
    const distance=position && target ? km(position,target) : undefined;
    const visible=!driver || selected===uid;
    return {
      wallet:wallet?{...wallet,passes,percent:rates.percent,
        pass:wallet.pass && wallet.pass.until>now?wallet.pass:undefined}:undefined,
      online:driver?!!drivers[uid]:!!Object.keys(drivers).length,
      position:visible?position:undefined,
      minutes:visible && distance!==undefined ? Math.max(1,Math.ceil(distance*1.25*60/22)):undefined,
      trip:t && visible ? {
        id:t.id,from:t.from,to:t.to,phase:t.phase,
        fare:t.fare??quote(t.from,t.to),
        percent:driver?t.percent:undefined,
        pin:!driver && t.phase==='accepted' ? t.pin : undefined,
      }:undefined
    };
  }
}
