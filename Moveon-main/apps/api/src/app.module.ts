import {MoneyController} from './modules/wallet/money.controller';
import { Module } from '@nestjs/common';
import { DbModule } from './db/db.module';
import { AuthModule } from './modules/auth/auth.module';
import { PlatformFeesModule } from './modules/platform-fees/platform-fees.module';
import { SeatInventoryModule } from './modules/seat-inventory/seat-inventory.module';
import { CashbackModule } from './modules/cashback/cashback.module';
import { RefundsModule } from './modules/refunds/refunds.module';
import { WalletModule } from './modules/wallet/wallet.module';
import { SettlementsModule } from './modules/settlements/settlements.module';
import { BookingsModule } from './modules/bookings/bookings.module';
import { MyBookingsModule } from './modules/my-bookings/my-bookings.module';
import { CheckoutModule } from './modules/checkout/checkout.module';
import { ListingsModule } from './modules/listings/listings.module';
import { SafetyModule } from './modules/safety/safety.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { TrackingModule } from './modules/tracking/tracking.module';
import { ChatModule } from './modules/chat/chat.module';
import { VerificationModule } from './modules/verification/verification.module';
import { ProfileModule } from './modules/profile/profile.module';
import { BusModule } from './modules/bus/bus.module';
import { OutboxModule } from './modules/outbox/outbox.module';
import { DisputesModule } from './modules/disputes/disputes.module';
import { FraudModule } from './modules/fraud/fraud.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AdminModule } from './modules/admin/admin.module';
import { HealthController } from './health.controller';

/**
 * Modular monolith: each module has clear boundaries so it can be extracted later.
 * Tracking and chat are registered separately.
 */
@Module({
  imports: [
    DbModule, RealtimeModule, AuthModule, PlatformFeesModule, SeatInventoryModule, CashbackModule, RefundsModule, WalletModule,
    SettlementsModule, BookingsModule, MyBookingsModule, CheckoutModule, ListingsModule, SafetyModule, TrackingModule, ChatModule,
    VerificationModule, ProfileModule, BusModule, OutboxModule, DisputesModule, FraudModule, AnalyticsModule, AdminModule,
  ],
  controllers: [MoneyController,HealthController],
})
export class AppModule {}
