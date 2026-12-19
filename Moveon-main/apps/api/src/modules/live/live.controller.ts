import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';
import { LiveService } from './live.service';

@Controller('live')
@UseGuards(JwtAuthGuard)
export class LiveController {
  constructor(private live: LiveService) {}

  @Post('listings/:id/position')
  report(@CurrentUser() u: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() b: any) { return this.live.reportPosition(u.sub, id, b); }

  @Get('bookings/:id/position')
  position(@CurrentUser() u: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Query('lat') lat?: string, @Query('lng') lng?: string) {
    const at = lat && lng && Number.isFinite(+lat) && Number.isFinite(+lng) ? { lat: +lat, lng: +lng } : undefined;
    return this.live.position(u.sub, id, at);
  }

  @Get('bookings/:id/messages')
  messages(@CurrentUser() u: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Query('after') after?: string) { return this.live.messages(u.sub, id, after); }

  @Post('bookings/:id/messages')
  send(@CurrentUser() u: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() b: any) { return this.live.send(u.sub, id, b?.text); }
}
