import { Body, Controller, Get, MessageEvent, Param, Post, Query, Sse, UseGuards } from '@nestjs/common';
import { Observable } from 'rxjs';
import { ChatService } from './chat.service';
import { JwtAuthGuard, RolesGuard, Roles, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

@Controller('chats')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(private c: ChatService) {}

  @Get() inbox(@CurrentUser() u: JwtPayload) { return this.c.inbox(u.sub); }
  @Post('bookings/:bookingId') open(@CurrentUser() u: JwtPayload, @Param('bookingId') id: string) { return this.c.openForBooking(u.sub, id); }
  @Post('support') support(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.c.startSupport(u.sub, b); }

  @Get(':id/messages') messages(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Query() q: Record<string, string>) { return this.c.messages(u.sub, id, q); }
  @Post(':id/messages') send(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.c.send(u.sub, id, b); }
  @Get(':id/receipt') receipt(@CurrentUser() u:JwtPayload,@Param('id') id:string){return this.c.receipt(u.sub,id)}
  @Post(':id/read') read(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { upTo: number }) { return this.c.markRead(u.sub, id, b?.upTo); }
  @Post(':id/report') report(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { details: string }) { return this.c.report(u.sub, id, b?.details); }
  @Sse(':id/stream') stream(@CurrentUser() u: JwtPayload, @Param('id') id: string): Promise<Observable<MessageEvent>> { return this.c.stream(u.sub, id); }
}

@Controller('calls')
@UseGuards(JwtAuthGuard)
export class CallsController {
  constructor(private c: ChatService) {}
  /** 501 until a masked-calling provider is configured. Real phone numbers are never returned. */
  @Post('bookings/:bookingId') call(@CurrentUser() u: JwtPayload, @Param('bookingId') id: string) { return this.c.startMaskedCall(u.sub, id); }
}

@Controller('admin/chats')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPPORT')
export class ChatAdminController {
  constructor(private c: ChatService) {}
  @Get('support') queue(@CurrentUser() u: JwtPayload) { return this.c.supportQueue(u.sub); }
  @Post(':id/claim') claim(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.c.claim(u.sub, id); }
  @Post(':id/close') close(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.c.closeSupport(u.sub, id); }
}
