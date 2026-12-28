'use client';
import {useEffect,useState} from 'react';
import {useAdmin} from '../Session';

type Doc={id:string;doc_type:string;user_id:string;registration_number?:string;expires_on?:string;viewUrl:string};
export default function Verification(){
 const request=useAdmin();
 const [rows,set]=useState<Doc[]>(),[error,fail]=useState(''),[busy,wait]=useState(false),[version,reload]=useState(0);
 useEffect(()=>{
  let active=true;
  fail('');set(undefined);
  request('verification/queue').then(data=>{if(active)set(data)}).catch(e=>{if(active)fail(e.message)});
  return ()=>{active=false};
 },[request,version]);
 async function decide(doc:Doc,decision:string,fields:FormData){
  const reason=String(fields.get('reason')||'').trim();
  const expiresOn=fields.get('expiry')||undefined;
  if(decision==='REJECTED'&&reason.length<5)return fail('Give a reason of at least five characters.');
  if(!confirm('Mark '+doc.doc_type+' as '+decision+'?'))return;
  wait(true);fail('');
  try{
   await request('verification/documents/'+doc.id+'/decision',{decision,expiresOn,reason:decision==='REJECTED'?reason:undefined});
   set(old=>old?.filter(d=>d.id!==doc.id));
  }catch(e){fail((e as Error).message)}finally{wait(false)}
 }
 return <>
  <h2>Driver verification</h2>
  <p>Review each original privately. Refresh to renew expired links.</p>
  <button disabled={busy} onClick={()=>reload(v=>v+1)}>Refresh queue</button>
  {error&&<p role="alert">{error}</p>}
  {!rows&&!error&&<p>Loading documents…</p>}
  {rows?.length===0&&<p>No pending documents.</p>}
  {rows?.map(d=><form key={d.id} onSubmit={e=>{
    e.preventDefault();
    const button=(e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null;
    if(button)void decide(d,button.value,new FormData(e.currentTarget));
  }}>
   <h3>{d.doc_type} · {d.registration_number||'Personal'}</h3>
   <p>Applicant {d.user_id}</p>
   {d.viewUrl?.startsWith('https://')&&<a href={d.viewUrl} target="_blank" rel="noreferrer">Open private document</a>}
   {['LICENCE','INSURANCE','PERMIT'].includes(d.doc_type)&&<label>Expiry <input type="date" name="expiry" defaultValue={d.expires_on}/></label>}
   <label>Reason for rejection <input name="reason" maxLength={300}/></label>
   <button disabled={busy} value="VERIFIED">Verify</button>
   <button disabled={busy} value="REJECTED">Reject</button>
  </form>)}
 </>
}
