'use client';
import {useEffect,useState,useRef} from 'react';
import {useAdmin} from '../Session';

type Data={
  promo?:{code:string;amount:number};
  totals:{gross:number;fees:number;passes:number;due:number;rides:number};
  paused:Record<string,boolean>;online:boolean;
  alerts:{id:string;actor:string;ride:string;at:number;ack?:number;resolved?:number}[];
  charges:{ride:string;actor:string;at:number;amount:number;waived?:number}[];
  trip?:{id:string;phase:string;vehicle:string;pickup:string;drop:string;fare:number;
    position?:{lat:number;lng:number}};
};
const money=(n:number)=>'₹'+(n/100).toFixed(2);
const path='instant-pricing/operations';
export default function Operations(){
  const request=useAdmin();
  const [data,set]=useState<Data>(),[error,report]=useState(''),[busy,wait]=useState(false);
  const [code,type]=useState(''),[amount,price]=useState('20');
  const version=useRef(0);
  useEffect(()=>{
    if(busy)return;
    let live=true;
    let timer:ReturnType<typeof setTimeout>;
    async function poll(){
      const n=++version.current;
      try{
        const next=await request(path);
        if(live && version.current===n){set(next);report('');}
      }catch(e){if(live){set(undefined);report((e as Error).message);}}
      if(live) timer=setTimeout(poll,5000);
    }
    void poll();
    return ()=>{live=false;clearTimeout(timer);};
  },[request,busy]);
  async function act(body:object){
    version.current++;wait(true);
    try{set(await request(path,body));report('');}
    catch(e){report((e as Error).message);}
    finally{wait(false);}
  }
  const t=data?.trip,p=t?.position,w=data?.totals;
  return <>
    <h2>Live test rides</h2>
    <p className="note">Two-account preview · Refreshes every 5 seconds · No emergency dispatch or real charges</p>
    {error && <p role="alert">{error}</p>}
    {!data&&!error&&<p>Connecting…</p>}
    {data&&w&&<>
      <section className="card" aria-live="polite">
        <h3>Test SOS · {data.alerts.filter(a=>!a.resolved).length} open</h3>
        {data.alerts.map(a=><div key={a.id}>
          <span className={'badge '+(a.resolved?'on':'off')}>{a.actor} · {a.ride.slice(0,8)}</span>
          {' '+new Date(a.at).toLocaleString()}
          {a.resolved?' · Resolved':<button disabled={busy}
            onClick={()=>act({action:a.ack?'resolve':'ack',id:a.id})}>{a.ack?'Resolve':'Acknowledge'}</button>}
        </div>)}
      </section>
      <section className="card">
        <h3>{t?t.vehicle+' · '+t.phase:'No current ride'}</h3>
        {t&&<p>{t.pickup} → {t.drop} · ₹{t.fare} · {t.id.slice(0,8)}</p>}
        {p?<a target="_blank" rel="noreferrer" href={'https://www.google.com/maps/search/?api=1&query='+p.lat+','+p.lng}>
          Driver location · {p.lat.toFixed(5)}, {p.lng.toFixed(5)}</a>:<small>No fresh matched GPS</small>}
      </section>
      <h3>All-time test earnings</h3>
      <div className="grid">{Object.entries({'Completed rides':w.rides,'Cash collected':money(w.gross),
        'Driver net':money(w.gross-w.fees-w.passes),'Commission':money(w.fees),
        'Pass sales':money(w.passes),'Commission due':money(w.due)}).map(([label,value])=>
        <div className="card" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
      <section className="card"><h3>Test accounts</h3>
        <p>Driver {data.online?'online':'offline'} · Pausing stops new bookings and preserves active trips.</p>
        {['passenger','driver'].map(actor=><button key={actor} disabled={busy}
          onClick={()=>act({action:data.paused[actor]?'resume':'pause',actor})}>
          {data.paused[actor]?'Resume':'Pause'} {actor}</button>)}
      </section>
      <section className="card"><h3>Instant ride promo</h3>
        <p>{data.promo?data.promo.code+' · ₹'+data.promo.amount+' off':'No active code'} · One use per test passenger</p>
        <input placeholder="Code" maxLength={16} value={code} onChange={e=>type(e.target.value.toUpperCase())}/>
        <input type="number" aria-label="Discount in rupees" value={amount} onChange={e=>price(e.target.value)}/>
        <button disabled={busy||!code} onClick={()=>act({action:'promo',code,amount:Number(amount)})}>Set active code</button>
        {data.promo && <button disabled={busy} onClick={()=>act({action:'promo',disable:true})}>Disable</button>}
      </section>
      <section className="card"><h3>Recent cancellation fees</h3>
        {!data.charges.length&&<small>No test fees</small>}
        {data.charges.map(c=><div key={c.ride}>{c.actor} · {new Date(c.at).toLocaleString()} · ₹{c.amount}
          {c.waived?' · Waived':<button disabled={busy} onClick={()=>act({action:'waive',ride:c.ride})}>Waive</button>}
        </div>)}
      </section>
    </>}
  </>;
}
