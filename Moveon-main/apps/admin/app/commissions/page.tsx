'use client';
import {useState} from 'react';
import Settings from '../Settings';
import {useAdmin} from '../Session';

const names={base:'Base ₹',minimum:'Minimum ₹',perKm:'₹ per km',percent:'Commission %'};
type Rates=Record<keyof typeof names,number>;
export default function Page(){
  const request=useAdmin();
  const [rates,set]=useState<Rates>();
  const [message,show]=useState('');
  const [busy,wait]=useState(false);
  async function load(body?:Rates){
    wait(true);
    try{
      set(await request('instant-pricing',body));
      show(body?'Saved for new requests.':'');
    }catch(e){show((e as Error).message);}
    finally{wait(false);}
  }
  return <>
    <Settings section="commissions"/>
    <details>
      <summary>Instant ride pricing · Test environment only</summary>
      <button disabled={busy} onClick={()=>load()}>Load current rates</button>
      {rates && <form onSubmit={e=>{e.preventDefault();void load(rates);}}>
        {(Object.keys(names) as (keyof Rates)[]).map(k=><label key={k}>{names[k]}
          <input type="number" required disabled={busy} min={k==='minimum'||k==='perKm'?1:0}
            max={k==='percent'?20:k==='perKm'?100:1000} value={rates[k]}
            onChange={e=>set({...rates,[k]:e.target.valueAsNumber})}/>
        </label>)}
        <button disabled={busy}>Save test pricing</button>
      </form>}
      <p role="status">{message}</p>
    </details>
  </>;
}
