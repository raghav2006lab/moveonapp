import { Fast2SmsSender } from './fast2sms';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OutboxController } from './outbox.controller';
import { OutboxService } from './outbox.service';
import { EMAIL_SENDER, NotConfiguredSender, PUSH_SENDER, SMS_SENDER } from './senders';

// API SLOTS: replace useClass below with real senders when the SMS, email and push services are chosen.
@Module({
  imports: [AuthModule],
  controllers: [OutboxController],
  providers: [
    OutboxService,
    { provide: SMS_SENDER, useClass: Fast2SmsSender },
    { provide: EMAIL_SENDER, useClass: NotConfiguredSender },
    { provide: PUSH_SENDER, useClass: NotConfiguredSender },
  ],
  exports: [OutboxService],
})
export class OutboxModule {}
