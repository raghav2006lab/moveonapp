import {ServiceUnavailableException} from '@nestjs/common';
import {sandbox} from '../../sandbox';

export function enabled(){
 const e=process.env;
 return !sandbox && e.MOVEON_HEALTH_ONLY!=='true' && e.NODE_ENV==='production' &&
   e.CASHFREE_LIVE_APPROVED==='true' && !!(e.CASHFREE_PG_ID && e.CASHFREE_PG_SECRET &&
   e.CASHFREE_PAYOUT_ID && e.CASHFREE_PAYOUT_SECRET && e.CASHFREE_PAYOUT_VERSION);
}
type Request={id:string;kind:string;amount:string|number;beneficiary?:string;phone:string;full_name:string};
export function validateResponse(r:Request,data:any){
 const id='mo'+r.id.replace(/-/g,''), amount=Number(r.amount)/100;
 if(r.kind==='withdraw'){
   if(data.transfer_id!==id || data.transfer_currency!=='INR' || data.transfer_amount!==amount ||
      !r.beneficiary || data.beneficiary_details?.beneficiary_id!==r.beneficiary) throw Error('Transfer mismatch');
   if(data.status==='SUCCESS' && data.transfer_utr) return {state:'confirmed'};
   if(['FAILED','REJECTED','REVERSED'].includes(data.status))return {state:'failed'};
 }else{
   if(data.link_id!==id || data.link_currency!=='INR'||data.link_amount!==amount)throw Error('Link mismatch');
   if(data.link_status==='PAID' && data.link_amount_paid===amount)return {state:'confirmed'};
   if(['EXPIRED','CANCELLED'].includes(data.link_status)&&!data.link_amount_paid)return {state:'failed'};
   if(data.link_status==='ACTIVE'){
     const url=new URL(data.link_url);
     if(url.origin!=='https://payments.cashfree.com'||url.username||url.password)throw Error('Invalid checkout');
     return {state:'pending',url:url.href};
   }
 }
 return {state:'pending'};
}
export async function cashfree(r:Request,create:boolean){
 if(!enabled())throw new ServiceUnavailableException('Live payments disabled');
 const e=process.env, payout=r.kind==='withdraw', id='mo'+r.id.replace(/-/g,''),amount=Number(r.amount)/100;
 const endpoint=payout?'/payout/transfers':'/pg/links';
 const fields=payout?{transfer_id:id,transfer_amount:amount,beneficiary_details:{beneficiary_id:r.beneficiary}}:
   {link_id:id,link_currency:'INR',link_amount:amount,link_purpose:r.kind==='tip'?'MoveOn trip tip':'MoveOn ride balance',
    customer_details:{customer_phone:r.phone.slice(-10),customer_name:r.full_name},
    link_partial_payments:false,link_notify:{send_sms:false,send_email:false},link_auto_reminders:false};
 try{
   const response=await fetch('https://api.cashfree.com'+endpoint+(create?'':payout?'?transfer_id='+id:'/'+id),{
     method:create?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(8000),
     headers:{'Content-Type':'application/json','x-api-version':payout?e.CASHFREE_PAYOUT_VERSION!:'2025-01-01',
       'x-client-id':payout?e.CASHFREE_PAYOUT_ID!:e.CASHFREE_PG_ID!,
       'x-client-secret':payout?e.CASHFREE_PAYOUT_SECRET!:e.CASHFREE_PG_SECRET!},
     body:create?JSON.stringify(fields):undefined});
   if(!response.ok)throw Error();
   if(create && payout)return {state:'pending'};
   return validateResponse(r,await response.json());
 }catch{throw new ServiceUnavailableException('Confirmation pending. Check status before retrying.');}
}
