import { RazorpayRefunds } from './razorpay';
import { Module } from '@nestjs/common';
import { RefundsService, DevRefundGateway, REFUND_GATEWAY } from './refunds.service';
import { RefundsController } from './refunds.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  providers: [RefundsService, { provide: REFUND_GATEWAY, useFactory: () => process.env.RAZORPAY_KEY_ID ? new RazorpayRefunds() : new DevRefundGateway() }],
  controllers: [RefundsController],
  exports: [RefundsService],
})
export class RefundsModule {}
