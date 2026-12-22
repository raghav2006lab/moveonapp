import { Module } from '@nestjs/common';
import { RefundsService, DevRefundGateway, REFUND_GATEWAY } from './refunds.service';
import { RefundsController } from './refunds.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  providers: [RefundsService, {provide: REFUND_GATEWAY,useValue:{async refund(){throw new Error('Manual refund review required')}}}],
  controllers: [RefundsController],
  exports: [RefundsService],
})
export class RefundsModule {}
