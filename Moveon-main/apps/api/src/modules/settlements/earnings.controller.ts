import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { SettlementsService } from './settlements.service';
import { JwtAuthGuard, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

@Controller('earnings')
@UseGuards(JwtAuthGuard)
export class EarningsController {
  constructor(private s: SettlementsService) {}

  @Get('summary')
  summary(@CurrentUser() u: JwtPayload) { return this.s.summary(u.sub); }

  @Get('settlements')
  list(@CurrentUser() u: JwtPayload, @Query('status') status?: string) { return this.s.list(u.sub, status); }
}
