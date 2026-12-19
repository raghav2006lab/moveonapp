import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { RefundsService } from './refunds.service';
import { JwtAuthGuard, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

@Controller('refunds')
@UseGuards(JwtAuthGuard)
export class RefundsController {
  constructor(private refunds: RefundsService) {}

  @Get('booking/:id')
  status(@CurrentUser() u: JwtPayload, @Param('id') id: string) {
    return this.refunds.statusForBooking(u.sub, id);
  }
}
