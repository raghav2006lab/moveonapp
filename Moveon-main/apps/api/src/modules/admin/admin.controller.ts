import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { SettlementsService } from '../settlements/settlements.service';
import { BookingsService } from '../bookings/bookings.service';
import { JwtAuthGuard, RolesGuard, Roles, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

/** Admin-only operations. Financial actions are audit-logged inside the services. */
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminController {
  constructor(private settlements: SettlementsService, private bookings: BookingsService) {}

  @Get('settlements')
  queue() { return this.settlements.queue(); }

  @Post('settlements/release-due')
  async release() { return { released: await this.settlements.releaseDue() }; }

  @Post('settlements/pay')
  pay(@CurrentUser() u: JwtPayload, @Body() b: { settlementIds: string[]; reference: string }) {
    return this.settlements.markPaid(u.sub, b.settlementIds, b.reference);
  }

  @Post('jobs/expire-stale-bookings')
  async expire() { return { expired: await this.bookings.expireStaleUnpaid() }; }
}
