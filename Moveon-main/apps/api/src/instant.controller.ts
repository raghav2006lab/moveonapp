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
  private dispatch=new TrialDispatch();
  constructor(@Inject(PG_POOL) private pool:Pool) {}

  @Post()
  async update(@CurrentUser() user:JwtPayload,@Body() body:any) {
    const {rows}=await this.pool.query('SELECT phone FROM users WHERE id=$1',[user.sub]);
    const phone=rows[0]?.phone;
    const driver=phone===normalizePhone(process.env.MOVEON_UAT_DRIVER_PHONE);
    if(!phone || (!driver && phone!==normalizePhone(process.env.MOVEON_OTP_TEST_PHONE))
       || body?.role!==(driver?'driver':'passenger'))
      throw new ForbiddenException('Use the designated test account for this app.');
    try { return this.dispatch.run(driver,body); }
    catch(e) { throw new BadRequestException((e as Error).message); }
  }
}
