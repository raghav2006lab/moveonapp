import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';
import { MyBookingsService } from './my-bookings.service';

@Controller('my/bookings')
@UseGuards(JwtAuthGuard)
export class MyBookingsController {
  constructor(private s: MyBookingsService) {}

  @Get() list(@CurrentUser() u: JwtPayload) { return this.s.list(u.sub); }
  @Get('published') published(@CurrentUser() u: JwtPayload) { return this.s.published(u.sub); }
  @Get(':id') one(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.one(u.sub, id); }
}
