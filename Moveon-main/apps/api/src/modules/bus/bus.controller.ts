import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';
import { BusService } from './bus.service';
import { TicketsService } from './tickets.service';

@Controller('bus')
@UseGuards(JwtAuthGuard)
export class BusController {
  constructor(private bus: BusService, private tickets: TicketsService) {}

  @Post('operators/:id/layouts')
  createLayout(@CurrentUser() u: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() b: any) { return this.bus.createLayout(u.sub, id, b); }

  @Get('operators/:id/layouts')
  layouts(@CurrentUser() u: JwtPayload, @Param('id', ParseUUIDPipe) id: string) { return this.bus.listLayouts(u.sub, id); }

  @Post('listings/:id/layout')
  attach(@CurrentUser() u: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() b: any) { return this.bus.attachLayout(u.sub, id, b?.layoutId); }

  @Get('listings/:id/seats')
  seats(@Param('id', ParseUUIDPipe) id: string) { return this.bus.seatMap(id); }

  @Post('listings/:id/seats/block')
  block(@CurrentUser() u: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() b: any) { return this.bus.blockSeats(u.sub, id, b); }

  @Get('listings/:id/manifest')
  manifest(@CurrentUser() u: JwtPayload, @Param('id', ParseUUIDPipe) id: string) { return this.bus.manifest(u.sub, id); }

  @Post('listings/:id/board')
  board(@CurrentUser() u: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() b: any) { return this.tickets.board(u.sub, id, b?.qr); }

  @Get('tickets/:bookingId')
  ticket(@CurrentUser() u: JwtPayload, @Param('bookingId', ParseUUIDPipe) id: string) { return this.tickets.ticket(u.sub, id); }
}
