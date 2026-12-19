import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';
import { FraudService } from './fraud.service';

@Controller('admin/fraud')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPPORT')
export class FraudController {
  constructor(private f: FraudService) {}

  @Get('flags') list(@Query('status') status?: string, @Query('severity') severity?: string) { return this.f.list(status, severity); }
  @Post('flags/:id/review') review(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.f.review(u.sub, id, b); }

  // A handler-level role replaces the class-level one: these are admin only.
  @Post('scan') @Roles('ADMIN') scan() { return this.f.scan(); }
  @Post('users/:id/restrict') @Roles('ADMIN') restrict(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.f.restrict(u.sub, id, b); }
  @Post('users/:id/unrestrict') @Roles('ADMIN') unrestrict(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.f.unrestrict(u.sub, id); }
}
