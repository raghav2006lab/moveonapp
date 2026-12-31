import type {Pricing} from './trial-wallet';

export const factors={Cab:1, Auto:0.75, Bike:0.55};
export type Mode=keyof typeof factors;
export function mode(value:unknown):Mode {
  if(value===undefined) return 'Cab';
  if(value==='Cab'||value==='Auto'||value==='Bike') return value;
  throw Error('Choose Cab, Auto or Bike');
}
export type Feedback={stars:number;comment:string};
export type Rewards={welcome?:boolean;invited?:boolean;credit?:number;rides?:number};
export function offers(r:Pricing,km:number,rewards:Rewards){
  const gross=Math.max(r.minimum,Math.round(r.base+km*1.25*r.perKm));
  return (Object.keys(factors) as Mode[]).map(vehicle=>{
    const fare=Math.round(gross*factors[vehicle]);
    return {vehicle,fare,discount:Math.min(fare-1,(rewards.credit??0)+(rewards.welcome?0:20))};
  });
}
export function feedback(body:any):Feedback{
  if(!Number.isInteger(body.stars)||body.stars<1||body.stars>5||
     typeof body.comment!=='string'||body.comment.length>200) throw Error('Choose 1–5 stars and up to 200 characters');
  return {stars:body.stars,comment:body.comment.trim()};
}
