// Sandbox only. Only the API can verify a payment, never a return URL or client flag.
export function sandboxReady(){
  return !!(process.env.CASHFREE_SANDBOX_ID && process.env.CASHFREE_SANDBOX_SECRET);
}
export async function paymentLink(ride:string,amount:number,create:boolean){
  if(!sandboxReady()||!Number.isSafeInteger(amount)||amount<1)throw Error('Sandbox checkout unavailable');
  const id='mo'+ride.replace(/-/g,'');
  const endpoint='https://sandbox.cashfree.com/pg/links';
  const headers={'Content-Type':'application/json','x-api-version':'2025-01-01',
    'x-client-id':process.env.CASHFREE_SANDBOX_ID!,'x-client-secret':process.env.CASHFREE_SANDBOX_SECRET!};
  const get=()=>fetch(endpoint+'/'+id,{headers,redirect:'error',signal:AbortSignal.timeout(6000)});
  let res=await get();
  if(create && res.status===404){
    res=await fetch(endpoint,{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(6000),
      body:JSON.stringify({link_id:id,link_amount:amount,link_currency:'INR',link_purpose:'MoveOn test ride',
        customer_details:{customer_name:'MoveOn Test',customer_phone:'9999999999'},
        link_notify:{send_sms:false,send_email:false,send_whatsapp:false},
        link_auto_reminders:false,link_partial_payments:false})});
  }
  if(!res.ok)throw Error('Sandbox request failed');
  const link=await res.json() as any;
  if(link.link_id!==id || link.link_currency!=='INR'||link.link_amount!==amount)
    throw Error('Payment mismatch');
  if(link.link_status==='PAID' && link.link_amount_paid===amount)return {paid:true};
  if(!create||link.link_status!=='ACTIVE')throw Error('Payment not confirmed');
  const url=new URL(link.link_url);
  if(url.origin!=='https://payments-test.cashfree.com'||url.username||url.password)
    throw Error('Invalid sandbox link');
  return {paid:false,url:url.href};
}
