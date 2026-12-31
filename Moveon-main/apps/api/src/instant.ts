import { randomInt, randomUUID } from 'node:crypto';

type Point = {lat:number; lng:number};
type Stop = Point & {name:string};
type Trip = {
  id:string; from:Stop; to:Stop; pin:string; attempts:number;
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

// One isolated UAT pair, single API process. No commercial dispatch or ledger writes.
export class TrialDispatch {
  private trip?:Trip;
  private position?:Point;
  private seen=0;

  run(driver:boolean, body:any, now=Date.now()) {
    const action=body?.action;
    if(this.trip && this.trip.until<=now) this.trip=undefined;
    if(now-this.seen>=30000) this.position=undefined;
    const trip=this.trip;
    const active=trip && !['completed','cancelled'].includes(trip.phase);
    const reject=()=>{throw Error('Ride changed or action unavailable. Refresh and try again.')};
    if(action==='status') {
      // Read only
    } else if(driver && action==='location') {
      this.position=point(body.position);
      this.seen=now;
    } else if(driver && action==='offline' && (!active || trip.phase==='waiting')) {
      this.position=undefined;
    } else if(!driver && action==='request' && !active) {
      const from=stop(body.from),to=stop(body.to);
      if(from.lat===to.lat && from.lng===to.lng) throw Error('Choose a different destination');
      this.trip={id:randomUUID(),from,to,phase:'waiting',until:now+120000,
        attempts:0,pin:String(randomInt(1000,10000))};
    } else if(trip && active && trip.id===body?.id) {
      if(action==='cancel' && trip.phase!=='riding' && (!driver || trip.phase==='accepted' || this.position)) {
        trip.phase='cancelled';
        trip.until=now+60000;
      } else if(driver && action==='accept' && trip.phase==='waiting' && this.position) {
        trip.phase='accepted';
        trip.until=now+3600000;
      } else if(driver && action==='start' && trip.phase==='accepted' && this.position) {
        if(body.pin!==trip.pin) {
          if(++trip.attempts>=5) { trip.phase='cancelled'; trip.until=now+60000; }
          throw Error('Incorrect PIN. Attempts left: '+(5-trip.attempts));
        }
        trip.phase='riding';
        trip.until=now+14400000;
      } else if(driver && action==='finish' && trip.phase==='riding') {
        trip.phase='completed';
        trip.until=now+60000;
      } else reject();
    } else reject();

    const t=this.trip;
    const matched=t && (t.phase==='accepted'||t.phase==='riding');
    return {
      online:!!this.position,
      position:matched ? this.position : undefined,
      trip:t && (!driver || matched || this.position) ? {
        id:t.id,from:t.from,to:t.to,phase:t.phase,
        pin:!driver && t.phase==='accepted' ? t.pin : undefined,
      }:undefined
    };
  }
}
