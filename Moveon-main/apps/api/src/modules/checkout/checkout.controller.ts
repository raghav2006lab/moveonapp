import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { CheckoutService, CreateBookingDto } from './checkout.service';
import { JwtAuthGuard, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

@Controller('checkout')
@UseGuards(JwtAuthGuard)
export class CheckoutController {
  constructor(private checkout: CheckoutService) {}

  @Post('bookings')
  create(@CurrentUser() u: JwtPayload, @Body() dto: CreateBookingDto) {
    return this.checkout.createBooking(u.sub, dto);
  }

  @Post('bookings/:id/retry-payment')
  retry(@CurrentUser() u: JwtPayload, @Param('id') id: string) {
    return this.checkout.retryPayment(u.sub, id);
  }
}
