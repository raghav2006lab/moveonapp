import { Module } from '@nestjs/common';
import { TrackingService } from './tracking.service';
import { TrackingController, PublicLiveController, TrackingAdminController } from './tracking.controllers';
import { DevRoutingProvider, ROUTING_PROVIDER } from './routing.provider';
import { RealtimeModule } from '../realtime/realtime.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule, RealtimeModule],
  providers: [TrackingService, { provide: ROUTING_PROVIDER, useClass: DevRoutingProvider }],
  controllers: [TrackingController, PublicLiveController, TrackingAdminController],
  exports: [TrackingService],
})
export class TrackingModule {}
