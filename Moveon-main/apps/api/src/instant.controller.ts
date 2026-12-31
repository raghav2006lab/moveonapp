import {paymentLink,sandboxReady} from './trial-cashfree';
import {control,overview} from './trial-operations';
import { withTransaction } from './db/tx';
import { Get, Body, Controller, ForbiddenException, BadRequestException, Post, UseGuards, Inject } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from './db/db.module';
import { JwtAuthGuard, RolesGuard, CurrentUser } from './modules/auth/guards';
import { JwtPayload } from './modules/auth/jwt';
import { normalizePhone, trialDrivers } from './modules/auth/auth.service';
import { TrialDispatch } from './instant';

@Controller('instant')
@UseGuards(JwtAuthGuard, RolesGuard)
export class InstantController {

  constructor(@Inject(PG_POOL) private pool:Pool) {}

  @Get('driver-profile')
  profile(@CurrentUser() user:JwtPayload){return this.setup(user);}

  @Post('driver-profile')
  save(@CurrentUser() user:JwtPayload,@Body() body:any){return this.setup(user,body??{});}

  private async setup(user:JwtPayload,body?:any){
    return withTransaction(this.pool,async c=>{
      const account=(await c.query('SELECT phone,flagged_duplicate FROM users WHERE id=$1',[user.sub])).rows[0];
      const phone=account?.phone;
      const simulated=phone===normalizePhone(process.env.MOVEON_OTP_TEST_PHONE);
      if(!phone || account.flagged_duplicate || (!simulated&&!trialDrivers().includes(phone)))
        throw new ForbiddenException('Driver preview is unavailable for this account.');
      const uid=simulated?'sim:'+user.sub:user.sub;
      const state=(await c.query('SELECT state FROM instant_trial WHERE id=1 FOR UPDATE')).rows[0].state;
      const profiles=state.driverProfiles??={};
      if(body!==undefined){
        const field=(key:string)=>{
          const value=typeof body[key]==='string'?body[key].trim():'';
          if(value.length<2||value.length>48)throw new BadRequestException('Check '+key);
          return value;
        };
        if(!['Cab','Bike','Auto'].includes(body.vehicle)||body.simulateDocuments!==true||
          !/^DEMO-[A-Z0-9]{1,8}$/.test(field('plate')))throw new BadRequestException('Use a test plate like DEMO-01 and confirm simulated documents.');
        if(state.trip?.assigned===uid&&['accepted','riding'].includes(state.trip.phase)&&state.trip.until>Date.now())
          throw new BadRequestException('Finish your ride before editing.');
        profiles[uid]={name:field('name'),city:field('city'),model:field('model'),colour:field('colour'),plate:field('plate'),vehicle:body.vehicle};
        if(state.drivers)delete state.drivers[uid];
        await c.query('UPDATE instant_trial SET state=$1::jsonb WHERE id=1',[JSON.stringify(state)]);
      }
      return {last4:phone.slice(-4),simulated,profile:profiles[uid]??null};
    });
  }

  @Post()
  async update(@CurrentUser() user:JwtPayload,@Body() body:any) {
    const {rows}=await this.pool.query('SELECT phone,flagged_duplicate FROM users WHERE id=$1',[user.sub]);
    const phone=rows[0]?.phone;
    const simulated=body?.role==='driver' && phone===normalizePhone(process.env.MOVEON_OTP_TEST_PHONE);
    const driver=simulated||trialDrivers().includes(phone);
    const uid=simulated?'sim:'+user.sub:user.sub;
    if(!phone || (!driver && phone!==normalizePhone(process.env.MOVEON_OTP_TEST_PHONE))
       || body?.role!==(driver?'driver':'passenger'))
      throw new ForbiddenException('Use the designated test account for this app.');
    if(rows[0].flagged_duplicate && ['request','schedule','accept','invite','pass','settle'].includes(body.action))
      throw new ForbiddenException('Account needs duplicate review');
    if(body.action==='checkout'&&!sandboxReady())throw new BadRequestException('Cashfree sandbox is disabled');
    let paid=false;
    let link:string|undefined;
    if(!driver && ['pay','verify'].includes(body.action)){
      const t=(await this.pool.query('SELECT state FROM instant_trial WHERE id=1')).rows[0].state.trip;
      if(!t?.checkout||t.id!==body.id||t.phase!=='riding'||t.until<=Date.now())throw new BadRequestException('No pending checkout');
      try{
        const result=await paymentLink(t.id,t.fare-(t.discount??0),body.action==='pay');
        paid=result.paid;
        link=result.url;
      }catch{throw new BadRequestException('Sandbox payment not confirmed. Check payment status and retry.');}
    }
    const result=await withTransaction(this.pool,async c=>{
      const row=await c.query('SELECT state FROM instant_trial WHERE id=1 FOR UPDATE');
      const profile=row.rows[0].state.driverProfiles?.[uid];
      if(simulated&&!profile)throw new ForbiddenException('Complete driver setup first.');
      if(simulated&&body.action==='location'&&body.vehicle!==profile.vehicle)throw new BadRequestException('Check your saved vehicle.');
      const verified=simulated || driver && !!(await c.query(`
        SELECT 1 WHERE EXISTS (SELECT 1 FROM documents WHERE user_id=$1 AND doc_type='LICENCE'
          AND status='VERIFIED' AND expires_on>=CURRENT_DATE)
        AND EXISTS (SELECT 1 FROM vehicles WHERE owner_id=$1 AND registration_number=$2
          AND status='VERIFIED')`,[user.sub,phone===normalizePhone(process.env.MOVEON_UAT_DRIVER_PHONE)?'UAT-CAR':'UAT-'+user.sub.slice(0,8)])).rowCount;
      const activeDriver=row.rows[0].state.trip?.assigned===uid;
      if(driver && rows[0].flagged_duplicate && !activeDriver && body.action==='location')
        throw new ForbiddenException('Account needs duplicate review');
      if(driver && !verified && ['location','accept','start','pass'].includes(body.action))
        throw new ForbiddenException('Verify your licence and test vehicle first.');
      const dispatch=new TrialDispatch(row.rows[0].state);
      const before=JSON.stringify(dispatch.state);
      let response;
      try {
        if(paid || link){
          const t=dispatch.state.trip;
          if(!t?.checkout || !t.assigned || t.id!==body.id || t.phase!=='riding' || t.until<=Date.now())
            throw Error('Checkout already closed');
          if(paid)dispatch.run(true,{action:'finish',id:t.id},Date.now(),t.assigned,true);
          response=dispatch.run(false,{action:'status'},Date.now(),user.sub);
        }else response=dispatch.run(driver,body,Date.now(),uid);
      }
      catch(e) { response=new BadRequestException((e as Error).message); }
      // Commit failed PIN counters as well as successful transitions.
      const after=JSON.stringify(dispatch.state);
      if(before!==after) await c.query('UPDATE instant_trial SET state=$1::jsonb WHERE id=1',[after]);
      if(response instanceof BadRequestException) return response;
      return driver ? {...response,verified,sandbox:sandboxReady()} : {...response,link};
    });
    if(result instanceof BadRequestException) throw result;
    return result;
  }
}


import {Roles} from './modules/auth/guards';
import {defaults} from './trial-wallet';

@Controller('admin/instant-pricing')
@UseGuards(JwtAuthGuard,RolesGuard)
@Roles('ADMIN')
export class TrialPricingController {
  constructor(@Inject(PG_POOL) private pool:Pool) {}
  @Get('operations')
  async dashboard(){
    const r=await this.pool.query('SELECT state FROM instant_trial WHERE id=1');
    return overview(r.rows[0].state,Date.now());
  }
  @Post('operations')
  async manage(@Body() body:any){
    return withTransaction(this.pool,async c=>{
      const row=await c.query('SELECT state FROM instant_trial WHERE id=1 FOR UPDATE');
      const state=row.rows[0].state;
      try { control(state,body,Date.now()); }
      catch(e){throw new BadRequestException((e as Error).message);}
      await c.query('UPDATE instant_trial SET state=$1::jsonb WHERE id=1',[JSON.stringify(state)]);
      return overview(state,Date.now());
    });
  }
  @Get()
  async read(){
    const r=await this.pool.query('SELECT state FROM instant_trial WHERE id=1');
    return r.rows[0].state.pricing??defaults;
  }
  @Post()
  async update(@Body() body:any){
    const {base,minimum,perKm,percent}=body??{};
    if(![base,minimum,perKm,percent].every(Number.isSafeInteger) ||
       base<0 || base>1000 || minimum<1 || minimum>1000 || perKm<1 || perKm>100 || percent<0 || percent>20)
      throw new BadRequestException('Check whole-number fare limits and commission (0–20%).');
    const rates={base,minimum,perKm,percent};
    await this.pool.query("UPDATE instant_trial SET state=jsonb_set(state,'{pricing}',$1::jsonb) WHERE id=1",
      [JSON.stringify(rates)]);
    return rates;
  }
}
