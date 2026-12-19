import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { TripsService } from './trips.service';
import { SafetyService } from './safety.service';
import { ReportsAdminService } from './reports-admin.service';
import { JwtAuthGuard, RolesGuard, Roles, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

@Controller('trips')
@UseGuards(JwtAuthGuard)
export class TripsController {
  constructor(private trips: TripsService) {}
  @Get(':bookingId/otp') otp(@CurrentUser() u: JwtPayload, @Param('bookingId') id: string) { return this.trips.getOtp(u.sub, id); }
  @Post(':bookingId/verify-otp') verify(@CurrentUser() u: JwtPayload, @Param('bookingId') id: string, @Body() b: { code: string }) { return this.trips.verifyOtp(u.sub, id, b?.code); }
}

@Controller('safety')
@UseGuards(JwtAuthGuard)
export class SafetyController {
  constructor(private s: SafetyService) {}
  @Post('sos') sos(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.sos(u.sub, b); }
  @Post('share') share(@CurrentUser() u: JwtPayload, @Body() b: { bookingId: string }) { return this.s.createShare(u.sub, b?.bookingId); }
  @Post('reports') report(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.report(u.sub, b); }
  @Post('reports/:id/appeal') appeal(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { text: string }) { return this.s.appeal(u.sub, id, b?.text); }
  @Post('blocks') block(@CurrentUser() u: JwtPayload, @Body() b: { userId: string }) { return this.s.block(u.sub, b?.userId); }
  @Delete('blocks/:userId') unblock(@CurrentUser() u: JwtPayload, @Param('userId') id: string) { return this.s.unblock(u.sub, id); }
}

@Controller('reviews')
@UseGuards(JwtAuthGuard)
export class ReviewsController {
  constructor(private s: SafetyService) {}
  @Post() create(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.review(u.sub, b); }
}

/** Public minimal trip-share view (no login). */
@Controller('t')
export class PublicShareController {
  constructor(private s: SafetyService) {}
  @Get(':token') view(@Param('token') t: string) { return this.s.publicShare(t); }
}

@Controller('admin/reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPPORT')
export class ReportsAdminController {
  constructor(private r: ReportsAdminService) {}
  @Get() list(@Query('status') s?: string) { return this.r.list(s); }
  @Get(':id') detail(@Param('id') id: string) { return this.r.detail(id); }
  @Post(':id/evidence') evidence(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.r.addEvidence(u.sub, id, b); }
  @Post(':id/transition') transition(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.r.transition(u.sub, id, b); }
}
