import { ServiceUnavailableException } from '@nestjs/common';

export function relayEnabled() {
  const e=process.env;
  return !!(e.EXOTEL_KEY && e.EXOTEL_TOKEN && e.EXOTEL_SID && /^[a-zA-Z0-9_-]+$/.test(e.EXOTEL_SID)
    && /^\+?\d{8,15}$/.test(e.EXOTEL_VIRTUAL_NUMBER||'') && ['api.exotel.com','api.in.exotel.com'].includes(e.EXOTEL_HOST||''));
}

// Exotel rings the requester first and connects the second leg using our virtual number.
// The provider response contains phone numbers. Never log or forward it.
export async function bridge(from:string,to:string){
  const e=process.env;
  if(!relayEnabled() || ![from,to].every(n=>/^\+91[6-9]\d{9}$/.test(n)) || from===to)
    throw new ServiceUnavailableException('Private calling is unavailable. Please use chat.');
  try {
    const response=await fetch('https://'+e.EXOTEL_HOST+'/v1/Accounts/'+e.EXOTEL_SID+'/Calls/connect',{
      method:'POST', redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{Authorization:'Basic '+Buffer.from(e.EXOTEL_KEY+':'+e.EXOTEL_TOKEN).toString('base64')},
      body:new URLSearchParams({From:from,To:to,CallerId:e.EXOTEL_VIRTUAL_NUMBER!,TimeLimit:'300',TimeOut:'25'})
    });
    if(!response.ok) throw Error();
    const raw=await response.text();
    const sid=raw.trimStart().startsWith('{')?JSON.parse(raw)?.Call?.Sid:raw.match(/<Sid>([^<]+)<\/Sid>/)?.[1];
    if(!sid)throw Error();
  } catch {throw new ServiceUnavailableException('Could not confirm the call. Use chat or try again later.')}
  return {requested:true};
}
