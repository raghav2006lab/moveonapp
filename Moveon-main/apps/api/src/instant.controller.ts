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
      const dispatch=new TrialDispatch(row.rows[0].state);
      const before=JSON.stringify(dispatch.state);
      let response;
      try { response=dispatch.run(driver,body,Date.now(),user.sub); }
      catch(e) { response=new BadRequestException((e as Error).message); }
      // Commit failed PIN counters as well as successful transitions.
      const after=JSON.stringify(dispatch.state);
      if(before!==after) await c.query('UPDATE instant_trial SET state=$1::jsonb WHERE id=1',[after]);
      return response;
    });
    if(result instanceof BadRequestException) throw result;
    return result;
  }
}
