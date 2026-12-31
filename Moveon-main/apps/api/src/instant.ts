import {Conversation,Plans,due,schedule,talk} from './trial-plans';
import {fee,raise,Ops} from './trial-operations';
import {offers, mode, Mode, Rewards, Feedback, feedback} from './trial-options';
import {defaults, Pricing, Wallet, empty, manage, complete, passes} from './trial-wallet';
import { randomInt, randomUUID } from 'node:crypto';

type Point = {lat:number; lng:number};
type Stop = Point & {name:string};
type Trip = Conversation & {
  checkout?:boolean; originalPercent?:number; originalFare?:number; promo?:string;
  acceptedAt?:number; vehicle?:Mode; discount?:number; review?:Feedback; fare?:number; percent?:number; declined?:string[]; assigned?:string; id:string; from:Stop; to:Stop; pin:string; attempts:number;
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

type Fix = {vehicle?:Mode;position:Point; seen:number};
type State = Plans & Ops & {rewards?:Rewards; byDriver?:Record<string,Feedback[]>;reviews?:Feedback[];pricing?:Pricing; wallets?:Record<string,Wallet>; trip?:Trip; drivers?:Record<string,Fix>};

function km(a:Point,b:Point) {
  const r=Math.PI/180;
  const h=Math.sin((a.lat-b.lat)*r/2)**2+
    Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((a.lng-b.lng)*r/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
}

export class TrialDispatch {
  constructor(public state:State={}) {}

  run(driver:boolean, body:any, now=Date.now(), uid='test', paymentVerified=false) {
    const action=body?.action;
    const rates=this.state.pricing??defaults;
    const rewards=this.state.rewards??={};
    let choices:ReturnType<typeof offers>|undefined;
    const wallet=driver ? ((this.state.wallets??={})[uid]??=empty()) : undefined;
    const quote=(a:Point,b:Point)=>Math.max(rates.minimum,Math.round(rates.base+km(a,b)*1.25*rates.perKm));
    const drivers=this.state.drivers??={};
    for(const [id,fix] of Object.entries(drivers))
      if(now-fix.seen>=30000) delete drivers[id];
    if(this.state.trip && this.state.trip.until<=now) delete this.state.trip;
    if(!this.state.trip && !this.state.paused?.passenger)this.state.trip=due(this.state,now);
    const trip=this.state.trip;
    const radius=(t:Trip)=>t.until-now<=40000?10:t.until-now<=80000?7:5;
    const nearest=(pickup:Point)=>{
      const pending=this.state.trip;
      if(!pending||pending.phase!=='waiting'||this.state.paused?.driver)return;
      const candidates=Object.keys(drivers)
        .filter(id=>(drivers[id].vehicle??'Cab')===(pending.vehicle??'Cab') && !pending.declined?.includes(id))
        .map(id=>({id,d:km(drivers[id].position,pickup)}))
        .filter(x=>x.d<=radius(pending)).sort((a,b)=>a.d-b.d||a.id.localeCompare(b.id));
      if(!candidates.length)return;
      const turn=Math.max(0,Math.floor((now-(pending.until-120000))/30000));
      return candidates[turn%candidates.length].id;
    };
    const eligible=trip && (trip.assigned??nearest(trip.from))===uid;
    const active=trip && !['completed','cancelled'].includes(trip.phase);
    const reject=()=>{throw Error('Ride changed or action unavailable. Refresh and try again.')};
    const actor=driver?'driver':'passenger';
    const assigned=trip && trip.assigned===uid && (trip.phase==='accepted'||trip.phase==='riding');
    if(this.state.paused?.[actor] && (action==='request'||action==='schedule'||action==='accept'||action==='pass'||(action==='location'&&!assigned)))
      throw Error('New trips are paused by the test administrator');
    if(driver && action==='location' && body.background===true && (!assigned || body.id!==trip?.id))
      throw Error('Background trip ended');
    if(!driver && action==='favourite'){
      const place=stop(body.place);
      const saved=this.state.favourites??=[];
      const index=saved.findIndex(p=>p.lat===place.lat&&p.lng===place.lng);
      if(body.remove===true){if(index>=0)saved.splice(index,1);}
      else if(index<0){
        if(saved.length>=8)throw Error('Remove a favourite first');
        saved.push(place);
      }
    }else if(!driver && action==='unschedule'){
      this.state.plans=this.state.plans?.filter(p=>p.id!==body.planId);
    }else if(!driver && action==='review' && trip?.phase==='completed' && trip.id===body.id && !trip.review){
      trip.review=feedback(body);
      const reviews=this.state.byDriver??={};
      if(trip.assigned)reviews[trip.assigned]=[trip.review,...(reviews[trip.assigned]??[])].slice(0,30);
    } else if(!driver && action==='invite' && !active && !rewards.invited && !rewards.rides){
      if(body.code!=='TRIAL20') throw Error('Invalid driver invite');
      rewards.invited=true;
    } else if(wallet && (action==='pass'||action==='settle')) {
      manage(wallet,body,now);
    } else if(action==='status') {
      // Read only
    } else if(driver && action==='location') {
      const vehicle=mode(body.vehicle);
      if(active && trip.assigned===uid && vehicle!==(trip.vehicle??'Cab')) throw Error('Use the assigned vehicle');
      drivers[uid]={vehicle,position:point(body.position),seen:now};
    } else if(driver && action==='offline' && (!active || trip.phase==='waiting')) {
      delete drivers[uid];
    } else if(!driver && (action==='request'||action==='schedule'||action==='quotes') && !active) {
      const from=stop(body.from),to=stop(body.to);
      if(from.lat===to.lat && from.lng===to.lng) throw Error('Choose a different destination');
      choices=offers(rates,km(from,to),rewards);
      const promo=this.state.promo;
      if(body.code){
        if(!promo || promo.code!==body.code || this.state.used?.includes(promo.code))throw Error('Invalid or already used promo');
        choices=choices.map(c=>({...c,discount:Math.min(c.fare-1,promo.amount)}));
      }
      if(action==='request'||action==='schedule'){
        const vehicle=mode(body.vehicle);
        const {fare,discount}=choices.find(x=>x.vehicle===vehicle)!;
        const saving=body.apply===true?discount:0;
        if(body.total!==undefined && body.total!==fare-saving) throw Error('Fare changed. Compare again.');
        if(action==='schedule'){
          if(saving||body.code)throw Error('Schedule at standard fare only');
          schedule(this.state,body,{from,to,vehicle,fare,percent:rates.percent},now);
        }else this.state.trip={id:randomUUID(),from,to,vehicle,fare,promo:saving?body.code:undefined,discount:saving,percent:rates.percent,phase:'waiting',until:now+120000,
        attempts:0,pin:String(randomInt(1000,10000))};
      }
    } else if(trip && active && trip.id===body?.id && (!driver || eligible)) {
      if(['message','offer','agree','dismiss'].includes(action) && (trip.phase==='accepted'||trip.phase==='riding')){
        talk(trip,actor,body,now);
      }else if(action==='sos' && (trip.phase==='accepted'||trip.phase==='riding')){
        raise(this.state,actor,trip.id,now);
      } else if(action==='cancel' && trip.phase!=='riding' && (!driver || trip.phase==='accepted' || drivers[uid])) {
        if(driver && trip.phase==='waiting') (trip.declined??=[]).push(uid);
        else {
          const amount=fee(this.state,now);
          if(amount && body.confirmFee!==amount) throw Error('Confirm the updated test cancellation fee');
          if(amount)this.state.charges=[{ride:trip.id,actor,amount,at:now,owner:uid} as const,...(this.state.charges??[])].slice(0,50);
          if(driver && !this.state.alerts?.some(a=>a.ride===trip.id)){
            // A new request keeps the passenger's original quote, never the previous chat or PIN.
            this.state.trip={id:randomUUID(),from:trip.from,to:trip.to,vehicle:trip.vehicle,
              fare:trip.originalFare??trip.fare,percent:trip.originalPercent??rates.percent,
              discount:trip.discount,promo:trip.promo,declined:[...(trip.declined??[]),uid],
              phase:'waiting',until:now+120000,attempts:0,pin:String(randomInt(1000,10000))};
          }else{
            trip.phase='cancelled';
            trip.until=now+60000;
          }
        }
      } else if(driver && action==='accept' && trip.phase==='waiting' && drivers[uid]) {
        trip.originalPercent=trip.percent??rates.percent;
        trip.originalFare=trip.fare;
        trip.assigned=uid;
        if(wallet?.pass && wallet.pass.until>now) trip.percent=0;
        else trip.percent??=rates.percent;
        trip.acceptedAt=now;
        trip.phase='accepted';
        trip.until=now+3600000;
      } else if(driver && action==='start' && trip.phase==='accepted' && drivers[uid]) {
        if(trip.bid)throw Error('Accept or dismiss the offer before starting');
        if(body.pin!==trip.pin) {
          if(++trip.attempts>=5) { trip.phase='cancelled'; trip.until=now+60000; }
          throw Error('Incorrect PIN. Attempts left: '+(5-trip.attempts));
        }
        trip.phase='riding';
        trip.until=now+14400000;
      } else if(driver && action==='checkout' && trip.phase==='riding') {
        trip.checkout=true;
      } else if(driver && action==='finish' && trip.phase==='riding') {
        if(!!trip.checkout!==paymentVerified)throw Error('Verify sandbox payment first');
        complete(wallet!,trip.id,100*((trip.fare??quote(trip.from,trip.to))-(trip.discount??0)),trip.percent??rates.percent,now,paymentVerified);
        rewards.rides=(rewards.rides??0)+1;
        if(trip.promo)(this.state.used??=[]).push(trip.promo);
        else if(trip.discount){
          rewards.credit=Math.max(0,(rewards.credit??0)-Math.max(0,trip.discount-(rewards.welcome?0:20)));
          rewards.welcome=true;
        }
        if(rewards.invited && rewards.rides===1) rewards.credit=(rewards.credit??0)+20;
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
      paused:!!this.state.paused?.[actor],
      testFees:(this.state.charges??[]).filter(c=>c.actor===actor&&(!driver||c.owner===uid)&&!c.waived).reduce((n,c)=>n+c.amount,0),
      plans:driver?undefined:this.state.plans,favourites:driver?undefined:this.state.favourites,
      choices,rewards:driver?undefined:rewards,
      reviews:driver?this.state.byDriver?.[uid]:undefined,
      wallet:wallet?{...wallet,passes,percent:rates.percent,
        pass:wallet.pass && wallet.pass.until>now?wallet.pass:undefined}:undefined,
      online:driver?!!drivers[uid]:!!Object.keys(drivers).length,
      position:visible?position:undefined,
      minutes:visible && distance!==undefined ? Math.max(1,Math.ceil(distance*1.25*60/22)):undefined,
      trip:t && visible ? {
        checkout:t.checkout,radius:t.phase==='waiting'?radius(t):undefined,
        messages:matched?t.messages:undefined,bid:matched?t.bid:undefined,agreed:t.agreed,
        cancelFee:fee(this.state,now),
        alert:this.state.alerts?.filter(a=>a.actor===actor&&a.ride===t.id).map(a=>a.resolved?'Resolved':a.ack?'Acknowledged':'Open')[0],
        vehicle:t.vehicle??'Cab',discount:t.discount??0,review:t.review,
        remaining:Math.max(0,Math.ceil((t.until-now)/1000)),
        id:t.id,from:t.from,to:t.to,phase:t.phase,
        fare:t.fare??quote(t.from,t.to),
        percent:driver?t.percent:undefined,
        pin:!driver && t.phase==='accepted' ? t.pin : undefined,
      }:undefined
    };
  }
}
