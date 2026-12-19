import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { VerificationService } from './verification.service';
import { VerificationAdminService } from './verification-admin.service';
import { JwtAuthGuard, RolesGuard, Roles, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

@Controller()
@UseGuards(JwtAuthGuard)
export class VerificationController {
  constructor(private v: VerificationService) {}
  @Post('vehicles') addVehicle(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.v.addVehicle(u.sub, b); }
  @Get('vehicles') vehicles(@CurrentUser() u: JwtPayload) { return this.v.listVehicles(u.sub); }
  @Post('verification/documents/presign') presign(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.v.presign(u.sub, b); }
  @Post('verification/documents') submit(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.v.submitDocument(u.sub, b); }
  @Post('verification/roles') role(@CurrentUser() u: JwtPayload, @Body() b: { role: string }) { return this.v.requestRole(u.sub, b?.role); }
  @Get('verification/status') status(@CurrentUser() u: JwtPayload) { return this.v.status(u.sub); }
  @Post('operators') operator(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.v.applyOperator(u.sub, b); }
}

@Controller('admin/verification')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'VERIFICATION_STAFF')
export class VerificationAdminController {
  constructor(private a: VerificationAdminService) {}
  @Get('queue') queue() { return this.a.queue(); }
  @Post('documents/:id/decision') decide(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.a.decide(u.sub, id, b); }
  @Post('operators/:id/decision') operator(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.a.decideOperator(u.sub, id, b); }
  @Post('jobs/expire') async expire() { return { expired: await this.a.expireDocuments() }; }
}
