import {sandbox} from './sandbox';
import {DispatchController} from './dispatch.controller';
import {TrialWorker} from './trial-worker';
import { InstantController, TrialPricingController } from './instant.controller';
import {ProfileModule} from './modules/profile/profile.module';
import { Module } from '@nestjs/common';
import { DbModule } from './db/db.module';
import { HealthController } from './health.controller';
import { AuthModule } from './modules/auth/auth.module';
import { ListingsModule } from './modules/listings/listings.module';
import { CheckoutModule } from './modules/checkout/checkout.module';
import { MyBookingsModule } from './modules/my-bookings/my-bookings.module';
import { TrackingModule } from './modules/tracking/tracking.module';
import { ChatModule } from './modules/chat/chat.module';
import { TripsController } from './modules/safety/safety.controllers';
import { TripsService } from './modules/safety/trips.service';

@Module({
  imports: [ProfileModule, DbModule, AuthModule, ListingsModule, CheckoutModule, MyBookingsModule, TrackingModule, ChatModule],
  controllers: [...(sandbox?[DispatchController]:[TrialPricingController, InstantController]), HealthController, TripsController],
  providers: [TripsService,...(sandbox?[]:[TrialWorker])],
})
export class RidePreviewModule {}
