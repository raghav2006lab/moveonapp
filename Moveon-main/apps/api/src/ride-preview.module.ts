import {MoneyController} from './modules/wallet/money.controller';
import {VerificationModule} from './modules/verification/verification.module';
import {sandbox} from './sandbox';
import {DispatchController} from './dispatch.controller';
import {TrialWorker} from './trial-worker';
import { InstantController, TrialPricingController } from './instant.controller';
import {ProfileModule} from './modules/profile/profile.module';
import { BusService } from './modules/bus/bus.service';
import { JwtAuthGuard } from './modules/auth/guards';
import { Controller, Get, Param, ParseUUIDPipe, UseGuards, Module } from '@nestjs/common';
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

// Passenger access only. Operator actions stay outside the preview.
@Controller('bus')
@UseGuards(JwtAuthGuard)
class PreviewSeatsController {
  constructor(private readonly bus: BusService) {}

  @Get('listings/:id/seats')
  seats(@Param('id', ParseUUIDPipe) id: string) {
    return this.bus.seatMap(id);
  }
}

@Module({
  imports: [...(sandbox ? [VerificationModule] : []), ProfileModule, DbModule, AuthModule, ListingsModule, CheckoutModule, MyBookingsModule, TrackingModule, ChatModule],
  controllers: [MoneyController,PreviewSeatsController, ...(sandbox?[DispatchController]:[TrialPricingController, InstantController]), HealthController, TripsController],
  providers: [BusService, TripsService,...(sandbox?[]:[TrialWorker])],
})
export class RidePreviewModule {}
