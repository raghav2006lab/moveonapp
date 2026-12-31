import {randomUUID} from 'node:crypto';
import type {TrialDispatch} from './instant';

type Actor='driver'|'passenger';
type Incident={id:string;ride:string;at:number;actor:Actor;ack?:number;resolved?:number};
type Charge={owner?:string;ride:string;actor:Actor;amount:number;at:number;waived?:number};
export type Ops={
  alerts?:Incident[]; charges?:Charge[]; paused?:Partial<Record<Actor,boolean>>;
};
type State=TrialDispatch['state'];

export function raise(s:State,actor:Actor,ride:string,at:number){
  const alerts=s.alerts??=[];
  if(alerts.some(a=>a.ride===ride && a.actor===actor && !a.resolved))return;
  s.alerts=[{id:randomUUID(),ride,at,actor},...alerts.filter(a=>!a.resolved),
    ...alerts.filter(a=>a.resolved).slice(0,20)];
}
export function fee(s:State,now:number){
  const t=s.trip;
  return t?.phase==='accepted' && t.acceptedAt!==undefined && now-t.acceptedAt>=120000 &&
    !s.alerts?.some(a=>a.ride===t.id)?25:0;
}
export function control(s:State,body:any,now:number){
  const action=body?.action;
  if(action==='promo'){
    if(body.disable===true){delete s.promo;return;}
    if(typeof body.code!=='string'||! /^[A-Z0-9]{4,16}$/.test(body.code)||body.code==='TRIAL20'||
       s.used?.includes(body.code)||!Number.isInteger(body.amount)||body.amount<1||body.amount>100)
      throw Error('Use a new 4–16 character code and ₹1–100');
    s.promo={code:body.code,amount:body.amount};
    return;
  }
  if(action==='pause'||action==='resume'){
    const actor:Actor=body.actor;
    if(actor!=='driver'&&actor!=='passenger') throw Error('Select an account');
    (s.paused??={})[actor]=action==='pause';
    if(actor==='driver' && action==='pause' && !['accepted','riding'].includes(s.trip?.phase??'')) s.drivers={};
    return;
  }
  if(action==='waive'){
    const c=s.charges?.find(x=>x.ride===body.ride);
    if(!c||c.waived)throw Error('Charge unavailable');
    c.waived=now;
    return;
  }
  const a=s.alerts?.find(x=>x.id===body?.id);
  if(!a||a.resolved)throw Error('Alert unavailable');
  if(action==='ack'&&!a.ack)a.ack=now;
  else if(action==='resolve'&&a.ack)a.resolved=now;
  else throw Error('Acknowledge the open alert first');
}
export function overview(s:State,now:number){
  const t=s.trip && s.trip.until>now?s.trip:undefined;
  const assigned=t?.assigned && (t.phase==='accepted'||t.phase==='riding')?s.drivers?.[t.assigned]:undefined;
  const totals=Object.values(s.wallets??{}).reduce((a,w)=>({
    gross:a.gross+w.gross,fees:a.fees+w.fees,passes:a.passes+w.planCost,
    due:a.due+w.due,rides:a.rides+w.count
  }),{gross:0,fees:0,passes:0,due:0,rides:0});
  return {totals,promo:s.promo,paused:s.paused??{},alerts:s.alerts??[],charges:s.charges??[],
    online:Object.values(s.drivers??{}).some(x=>now-x.seen<30000),
    trip:t?{id:t.id,phase:t.phase,vehicle:t.vehicle??'Cab',pickup:t.from.name,drop:t.to.name,
      fare:(t.fare??0)-(t.discount??0),position:assigned&&now-assigned.seen<30000?assigned.position:undefined}:undefined};
}
