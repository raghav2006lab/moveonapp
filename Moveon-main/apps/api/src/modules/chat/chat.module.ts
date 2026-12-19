import { Module } from '@nestjs/common';
import { ChatService } from './chat.service';
import { ChatController, CallsController, ChatAdminController } from './chat.controllers';
import { CALL_MASKING_PROVIDER, DevCallMaskingProvider } from './call-masking.provider';
import { RealtimeModule } from '../realtime/realtime.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule, RealtimeModule],
  providers: [ChatService, { provide: CALL_MASKING_PROVIDER, useClass: DevCallMaskingProvider }],
  controllers: [ChatController, CallsController, ChatAdminController],
  exports: [ChatService],
})
export class ChatModule {}
