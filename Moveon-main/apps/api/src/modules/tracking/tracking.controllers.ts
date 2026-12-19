import { Body, Controller, Get, MessageEvent, Param, Post, Sse, UseGuards } from '@nestjs/common';
import { Observable } from 'rxjs';
import { TrackingService } from './tracking.service';
import { JwtAuthGuard, RolesGuard, Roles, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

@Controller('tracking')
@UseGuards(JwtAuthGuard)
export class TrackingController {
  constructor(private t: TrackingService) {}

  // publisher / operator (trip owner)
  @Get('mine') mine(@CurrentUser() u: JwtPayload) { return this.t.mine(u.sub); }
  @Post('listings/:id/start') start(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.t.start(u.sub, id); }
  @Post('listings/:id/ping') ping(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.t.ping(u.sub, id, b); }
  @Post('listings/:id/end') end(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.t.end(u.sub, id); }
  @Get('listings/:id') owner(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.t.ownerSnapshot(u.sub, id); }

  // passenger
  @Get('bookings/:id') snapshot(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.t.passengerSnapshot(u.sub, id); }
  @Sse('bookings/:id/stream') stream(@CurrentUser() u: JwtPayload, @Param('id') id: string): Promise<Observable<MessageEvent>> { return this.t.streamForBooking(u.sub, id); }
  @Post('shares/:bookingId/revoke') revoke(@CurrentUser() u: JwtPayload, @Param('bookingId') id: string) { return this.t.revokeShares(u.sub, id); }
}

/** Public live view for a shared trip link (no login). Complements GET /t/:token in the safety module. */
@Controller('t')
export class PublicLiveController {
  constructor(private t: TrackingService) {}
  @Get(':token/live') live(@Param('token') token: string) { return this.t.publicLive(token); }
}

@Controller('admin/tracking')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class TrackingAdminController {
  constructor(private t: TrackingService) {}
  @Post('jobs/purge') purge(@CurrentUser() u: JwtPayload) { return this.t.purge(u.sub); }
}
