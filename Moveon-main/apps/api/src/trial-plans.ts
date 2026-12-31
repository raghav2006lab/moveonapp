import {randomUUID,randomInt} from 'node:crypto';
import type {Mode} from './trial-options';

type Place={lat:number;lng:number;name:string};
type Plan={id:string;at:number;days:number;from:Place;to:Place;vehicle:Mode;fare:number;percent:number};
type Actor='driver'|'passenger';
export type Conversation={
  messages?:{actor:Actor;text:string;at:number}[];
  bid?:{actor:Actor;amount:number;id:string};
  agreed?:boolean;
};
export type Plans={
  plans?:Plan[]; favourites?:Place[];
  promo?:{code:string;amount:number}; used?:string[];
};
export function schedule(s:Plans,b:any,details:Omit<Plan,'id'|'at'|'days'>,now:number){
  if(!Number.isSafeInteger(b.at)||b.at<now+60000||b.at>now+90*86400000||![0,1,7].includes(b.days))
    throw Error('Choose a pickup 1 minute to 90 days ahead');
  const plans=s.plans??=[];
  if(plans.length>=5)throw Error('Remove a planned ride first');
  if(plans.some(p=>Math.abs(p.at-b.at)<120000))throw Error('Pickup windows overlap');
  plans.push({...details,id:randomUUID(),at:b.at,days:b.days});
  plans.sort((a,b)=>a.at-b.at);
}

export function due(s:Plans,now:number){
  let next:Plan|undefined;
  for(const p of s.plans??[]){
    if(p.at>now)continue;
    const period=p.days*86400000;
    if(period)p.at+=Math.floor((now-p.at)/period)*period;
    if(now<p.at+120000 && !next)next={...p};
    else if(now<p.at+120000)continue;
    p.at=period?p.at+period:0;
  }
  if(s.plans)s.plans=s.plans.filter(p=>p.at).sort((a,b)=>a.at-b.at);
  if(next)return {id:randomUUID(),from:next.from,to:next.to,vehicle:next.vehicle,fare:next.fare,
    percent:next.percent,phase:'waiting' as const,until:next.at+120000,attempts:0,pin:String(randomInt(1000,10000))};
}

export function talk(t:Conversation & {phase:string;fare?:number;discount?:number},actor:Actor,b:any,now:number){
  if(b.action==='message'){
    if(typeof b.text!=='string'||!b.text.trim()||b.text.length>240)throw Error('Enter 1–240 characters');
    const messages=t.messages??=[];
    messages.push({actor,text:b.text.trim(),at:now});
    if(messages.length>40)messages.shift();
    return;
  }
  if(t.phase!=='accepted'||t.agreed||!t.fare)throw Error('Fare is locked');
  const saving=t.discount??0;
  const net=t.fare-saving;
  if(b.action==='offer' && !t.bid){
    if(!Number.isInteger(b.amount)||b.amount===net||Math.abs(b.amount-net)>net*0.2)
      throw Error('Offer a different whole-rupee fare within 20%');
    t.bid={actor,id:randomUUID(),amount:b.amount};
  }else if(t.bid && b.bidId===t.bid.id){
    if(b.action==='agree'&&actor!==t.bid.actor){
      t.fare=t.bid.amount+saving;
      t.agreed=true;
    }else if(b.action!=='dismiss')throw Error('The other participant must accept');
    delete t.bid;
  }else throw Error('Offer changed. Refresh and retry.');
}
