import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';
import { DisputesService } from './disputes.service';

@Controller('disputes')
@UseGuards(JwtAuthGuard)
export class DisputesController {
  constructor(private d: DisputesService) {}

  @Post() open(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.d.open(u.sub, b); }
  @Get() mine(@CurrentUser() u: JwtPayload) { return this.d.mine(u.sub); }
  @Get(':id') get(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.d.get(u.sub, id); }
  @Post(':id/messages') message(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.d.message(u.sub, id, b?.text); }
}

@Controller('admin/disputes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPPORT')
export class DisputesAdminController {
  constructor(private d: DisputesService) {}

  @Get() queue(@CurrentUser() u: JwtPayload) { return this.d.queue(u.sub); }
  @Get(':id') detail(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.d.detail(u.sub, id); }
  @Post(':id/claim') claim(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.d.claim(u.sub, id); }
  @Post(':id/note') note(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.d.note(u.sub, id, b); }
  @Post(':id/resolve') resolve(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) {
    return this.d.resolve(u.sub, u.roles.includes('ADMIN'), id, b);
  }
}
