import {WalletService} from './wallet.service';
import {BadRequestException,Body,ConflictException,Controller,ForbiddenException,Get,Inject,Post,UseGuards} from '@nestjs/common';
import {randomUUID} from 'crypto';
import {Pool,PoolClient} from 'pg';
import {PG_POOL} from '../../db/db.module';
import {withTransaction} from '../../db/tx';
import {CurrentUser,JwtAuthGuard} from '../auth/guards';
import type {JwtPayload} from '../auth/jwt';
import {cashfree,enabled} from './cashfree';

const eligible=`FROM settlements s JOIN bookings b ON b.id=s.booking_id
  WHERE s.payee_user_id=$1 AND s.status='AVAILABLE' AND s.withdrawal_id IS NULL
    AND b.payment_status='SUCCESS' AND b.booking_status='COMPLETED'
    AND NOT EXISTS(SELECT FROM disputes d WHERE d.booking_id=b.id AND
       (d.status IN ('OPEN','IN_REVIEW') OR d.outcome='MANUAL_FINANCE_REVIEW'))`;
async function tips(db:Pool|PoolClient,user:string){
 const result=await db.query(`SELECT COALESCE(sum(CASE WHEN kind='tip' THEN amount ELSE -tip_portion END),0) total
 FROM money_requests WHERE (kind='tip' AND recipient=$1 AND state='confirmed') OR
 (kind='withdraw' AND user_id=$1 AND state<>'failed')`,[user]);
 return Number(result.rows[0].total);
}

@Controller('money')
@UseGuards(JwtAuthGuard)
export class MoneyController{
 constructor(@Inject(PG_POOL) private db:Pool){}
 private async live(){
   return enabled() && (await this.db.query("select current_database()='neondb' as live")).rows[0].live;
 }
 @Get() async view(@CurrentUser() u:JwtPayload){
   if(!await this.live())return {enabled:false};
   const open=(await this.db.query("select kind,amount,id from money_requests where user_id=$1 and state='pending'",[u.sub])).rows[0];
   const earnings=Number((await this.db.query('SELECT COALESCE(sum(s.net),0) amount '+eligible,[u.sub])).rows[0].amount);
   const verified=(await this.db.query('SELECT 1 FROM payout_beneficiaries WHERE user_id=$1 AND revoked_at IS NULL',[u.sub])).rowCount===1;
   const available=earnings+await tips(this.db,u.sub);
   return {enabled:true,available,verified,open,balance:await new WalletService(this.db).balance(u.sub)};
 }
 @Post() async request(@CurrentUser() u:JwtPayload,@Body() b:any){
   if(!await this.live())throw new ForbiddenException('Live money is disabled');
   const check=b?.kind==='check';
   const request=await withTransaction(this.db,async c=>{
     const user=(await c.query(`SELECT phone,full_name FROM users WHERE id=$1 AND NOT is_demo AND NOT flagged_duplicate
      AND (restricted_until IS NULL OR restricted_until<now()) FOR UPDATE`,[u.sub])).rows[0];
     if(!user?.full_name || !/^\+91[6-9]\d{9}$/.test(user.phone))throw new ForbiddenException('Complete your account');
     const pending=(await c.query("SELECT * FROM money_requests WHERE user_id=$1 AND state='pending'",[u.sub])).rows[0];
     if(check){
       if(!pending || pending.id!==b.id)throw new ConflictException('Refresh your balance');
       return {...pending,...user};
     }
     if(pending)throw new ConflictException('Check your previous transaction first');
     const {kind,amount}=b||{};
     if(!['deposit','withdraw','tip'].includes(kind)||!Number.isSafeInteger(amount)||amount<100 ||
         amount>(kind==='tip'?100000:10000000))throw new BadRequestException('Invalid amount in paise');
     const id=randomUUID();
     let recipient,beneficiary,portion=0,ids:string[]=[];
     if(kind==='tip'){
       if(typeof b.trip!=='string'||!/^[a-f0-9-]{36}$/i.test(b.trip))throw new BadRequestException('Invalid trip');
       const row=(await c.query(`SELECT l.publisher_id recipient FROM bookings b JOIN listings l ON l.id=b.listing_id
         WHERE b.id=$1 AND b.passenger_id=$2 AND b.booking_status='COMPLETED' AND b.payment_status='SUCCESS'
         AND l.category IN ('CAR_POOL','TAXI','OFFICE_COMMUTE') AND NOT l.is_demo
         UNION ALL SELECT (t->>'driver')::uuid FROM instant_trial i CROSS JOIN LATERAL jsonb_array_elements(i.state#>'{v2,trips}') t
         WHERE t->>'id'=$1::uuid::text AND t->>'passenger'=$2::uuid::text AND t->>'phase'='completed' AND t->>'kind'='ride'`,[b.trip,u.sub])).rows[0];
       recipient=row?.recipient;
       if(!recipient || recipient===u.sub)throw new ForbiddenException('Choose your own completed ride');
       if((await c.query("SELECT 1 FROM money_requests WHERE trip=$1 AND state<>'failed'",[b.trip])).rowCount)throw new ConflictException('Tip already submitted');
     }
     if(kind==='withdraw'){
       if(Math.floor(Date.now()/1000)-u.iat>600)throw new ForbiddenException('Sign in again before withdrawing');
       beneficiary=(await c.query('SELECT beneficiary_id FROM payout_beneficiaries WHERE user_id=$1 AND revoked_at IS NULL FOR UPDATE',[u.sub])).rows[0]?.beneficiary_id;
       if(!beneficiary)throw new ForbiddenException('Verify your bank account first');
       await c.query('LOCK TABLE disputes IN SHARE MODE');
       const settlements=(await c.query('SELECT s.id,s.net '+eligible+' ORDER BY s.id FOR UPDATE OF s,b',[u.sub])).rows;
       ids=settlements.map(s=>s.id);
       portion=await tips(c,u.sub);
       if(amount!==settlements.reduce((a,s)=>a+Number(s.net),portion))throw new ConflictException('Balance changed. Review it again.');
     }
     const row=(await c.query(`INSERT INTO money_requests(id,user_id,kind,amount,recipient,trip,beneficiary,tip_portion)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[id,u.sub,kind,amount,recipient,kind==='tip'?b.trip:null,beneficiary,portion])).rows[0];
     if(ids.length)await c.query('UPDATE settlements SET withdrawal_id=$1 WHERE id=ANY($2)',[id,ids]);
     return {...row,...user};
   });
   const result=await cashfree(request,!check);
   if(result.state==='pending')return result;
   return withTransaction(this.db,async c=>{
     const updated=await c.query("UPDATE money_requests SET state=$2,updated_at=now() WHERE id=$1 AND state='pending' RETURNING id",[request.id,result.state]);
     if(!updated.rowCount)throw new ConflictException('Already processed. Refresh your balance.');
     if(result.state==='failed'){
       await c.query('UPDATE settlements SET withdrawal_id=NULL WHERE withdrawal_id=$1',[request.id]);
     }else if(request.kind==='deposit'){
       await c.query(`INSERT INTO ledger_entries(ledger,entry_type,amount,user_id,reference,idempotency_key)
        VALUES('WALLET','CREDIT',$1,$2,'Cashfree deposit',$3)`,[request.amount,u.sub,'cf:'+request.id]);
     }else if(request.kind==='withdraw'){
       const payout=(await c.query('INSERT INTO payouts(payee_user_id,amount,reference) VALUES($1,$2,$3) RETURNING id',[u.sub,request.amount,'cf:'+request.id])).rows[0];
       await c.query(`WITH paid AS (UPDATE settlements SET status='PAID',paid_at=now(),payout_id=$2 WHERE withdrawal_id=$1 RETURNING booking_id)
         UPDATE bookings SET settlement_status='PAID' WHERE id IN(SELECT booking_id FROM paid)`,[request.id,payout.id]);
     }
     return result;
   });
 }
}
