import {control,overview} from './trial-operations';
import { withTransaction } from './db/tx';
import { Body, Controller, ForbiddenException, BadRequestException, Post, UseGuards, Inject } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from './db/db.module';
import { JwtAuthGuard, RolesGuard, CurrentUser } from './modules/auth/guards';
import { JwtPayload } from './modules/auth/jwt';
import { normalizePhone } from './modules/auth/auth.service';
import { TrialDispatch } from './instant';

@Controller('instant')
@UseGuards(JwtAuthGuard, RolesGuard)
export class InstantController {

  constructor(@Inject(PG_POOL) private pool:Pool) {}

  @Post()
  async update(@CurrentUser() user:JwtPayload,@Body() body:any) {
    const {rows}=await this.pool.query('SELECT phone FROM users WHERE id=$1',[user.sub]);
    const phone=rows[0]?.phone;
    const driver=phone===normalizePhone(process.env.MOVEON_UAT_DRIVER_PHONE);
    if(!phone || (!driver && phone!==normalizePhone(process.env.MOVEON_OTP_TEST_PHONE))
       || body?.role!==(driver?'driver':'passenger'))
      throw new ForbiddenException('Use the designated test account for this app.');
    const result=await withTransaction(this.pool,async c=>{
      const row=await c.query('SELECT state FROM instant_trial WHERE id=1 FOR UPDATE');
      const verified=driver && !!(await c.query(`
        SELECT 1 WHERE EXISTS (SELECT 1 FROM documents WHERE user_id=$1 AND doc_type='LICENCE'
          AND status='VERIFIED' AND expires_on>=CURRENT_DATE)
        AND EXISTS (SELECT 1 FROM vehicles WHERE owner_id=$1 AND registration_number='UAT-CAR'
          AND status='VERIFIED')`,[user.sub])).rowCount;
      if(driver && !verified && ['location','accept','start','pass'].includes(body.action))
        throw new ForbiddenException('Verify your licence and test vehicle first.');
      const dispatch=new TrialDispatch(row.rows[0].state);
      const before=JSON.stringify(dispatch.state);
      let response;
      try { response=dispatch.run(driver,body,Date.now(),user.sub); }
      catch(e) { response=new BadRequestException((e as Error).message); }
      // Commit failed PIN counters as well as successful transitions.
      const after=JSON.stringify(dispatch.state);
      if(before!==after) await c.query('UPDATE instant_trial SET state=$1::jsonb WHERE id=1',[after]);
      if(response instanceof BadRequestException) return response;
      return driver ? {...response,verified} : response;
    });
    if(result instanceof BadRequestException) throw result;
    return result;
  }
}

import {Get} from '@nestjs/common';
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
