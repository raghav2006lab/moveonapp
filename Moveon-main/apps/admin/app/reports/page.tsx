'use client';
import { useState, useEffect } from 'react';
import { useAdmin } from '../Session';

const next: Record<string,string[]> = {
  RECEIVED:['EVIDENCE_COLLECTION','DISMISSED'], EVIDENCE_COLLECTION:['INVESTIGATING','DISMISSED'],
  INVESTIGATING:['TEMP_RESTRICTED','ACTION_TAKEN','DISMISSED'], TEMP_RESTRICTED:['ACTION_TAKEN','DISMISSED'],
  APPEALED:['DISMISSED','ACTION_TAKEN'],
};
export default function Reports() {
  const [section,setSection] = useState('reports');
  const [rows,setRows] = useState<any[]>([]);
  const [selected,select] = useState<any>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const request = useAdmin();
  const disputes = section === 'disputes';
  useEffect(() => {
    let active = true;
    request(section).then(r => { if(active) setRows(r); }).catch(e => { if(active) setError(e.message); });
    return () => { active=false; };
  }, [section,request]);
  async function inspect(id:string, action?:string, body?:object) {
    setBusy(true); setError('');
    const path = section+'/'+id;
    try {
      if (action) {
        if (!window.confirm('Confirm ' + action + ' for case ' + id + '?')) return;
        await request(path+'/'+action,body);
        select(undefined);
        setRows(await request(section));
      } else select(await request(path));
    } catch(e) { setError(e instanceof Error ? e.message : 'Request failed'); }
    finally { setBusy(false); }
  }
  const record = selected?.report ?? selected?.dispute;
  return <>
    <RideReports/><h2>Case review</h2>
    {['reports','disputes'].map(s => <button key={s} disabled={busy || section===s} onClick={() => {setRows([]); select(undefined); setSection(s); setError('');}}>{s}</button>)}
    <p role="alert">{error}</p>
    {record && <article className="card">
      <b>{record.kind} · {record.status}</b><p>{record.details}</p>
      {selected.events.map((ev:any) => <p key={ev.id}>{ev.kind} · {ev.body}</p>)}
      {disputes && !record.assignedTo ? <button disabled={busy} onClick={() => inspect(record.id,'claim',{})}>Claim dispute</button> :
        <form onSubmit={e => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const value = String(f.get('action')), note = String(f.get('note'));
          if (disputes) void inspect(record.id,value==='note'?'note':'resolve',value==='note'?{body:note}:{outcome:value,note});
          else void inspect(record.id,value==='evidence'?'evidence':'transition',{to:value,note,restrictDays:Number(f.get('days'))});
        }}>
          <select name="action" aria-label="Action">{(disputes ? ['note','MANUAL_FINANCE_REVIEW','NO_REFUND','REFUND_FULL'] : ['evidence',...(next[record.status] ?? [])]).map(a => <option key={a}>{a}</option>)}</select>
          <input required name="note" placeholder="Evidence or decision note" maxLength={1000} />
          {!disputes && record.status==='INVESTIGATING' && <label>Restriction days<input name="days" type="number" min="1" defaultValue="1"/></label>}
          <button disabled={busy}>Review action</button>
        </form>}
    </article>}
    {!rows.length && <p>No cases loaded.</p>}
    {rows.map(r => <section key={r.id} className="card"><b>{r.kind} · {r.status}</b> · {new Date(r.createdAt ?? r.created_at).toLocaleString()}
      <button disabled={busy} onClick={() => inspect(r.id)}>View case</button></section>)}
  </>;
}

function RideReports(){
 const request=useAdmin();
 const [cases,show]=useState<any[]>([]);
 const [error,fail]=useState('');
 async function load(){
 try{show(await request('payments/reports'));fail('')}catch(e){fail(String(e))}
 }
 async function review(id:string,fine:number){
 const decision=window.prompt('Explain the decision. Check both accounts and any valid reason before assigning a fine.');
 if(!decision||!window.confirm('Record ₹'+fine/100+' for '+id+'?'))return;
 try{await request('payments/'+id+'/review',{fine,decision});await load()}catch(e){fail(String(e))}
 }
 return <><h2>Missed rides</h2><button onClick={load}>Load pending reports</button>
 <p role="alert">{error}</p>
 {cases.map(r=><article className="card" key={r.booking_id}>
 <b>{r.reason} · {r.booking_id}</b><p>{r.note}</p><p>Reported account · {r.subject}</p>
 {[0,2000,3000].map(fine=><button key={fine} onClick={()=>review(r.booking_id,fine)}>{fine?'Record ₹'+fine/100:'Dismiss'}</button>)}
 </article>)}</>
}
