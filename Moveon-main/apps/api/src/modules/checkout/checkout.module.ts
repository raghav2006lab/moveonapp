import { Module } from '@nestjs/common';
import { CheckoutService } from './checkout.service';
import { CheckoutController } from './checkout.controller';
import { PaymentsController } from './payments.controller';
import { RazorpayTestGateway, DevPaymentGateway, PAYMENT_GATEWAY } from './payment.gateway';
import { PlatformFeesModule } from '../platform-fees/platform-fees.module';
import { SeatInventoryModule } from '../seat-inventory/seat-inventory.module';
import { BookingsModule } from '../bookings/bookings.module';
import { RefundsModule } from '../refunds/refunds.module';
import { WalletModule } from '../wallet/wallet.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [PlatformFeesModule, SeatInventoryModule, BookingsModule, RefundsModule, WalletModule, AuthModule],
  providers: [CheckoutService, { provide: PAYMENT_GATEWAY, useFactory: () => process.env.RAZORPAY_KEY_ID ? new RazorpayTestGateway() : new DevPaymentGateway() }],
  controllers: [CheckoutController, PaymentsController],
})
export class CheckoutModule {}
