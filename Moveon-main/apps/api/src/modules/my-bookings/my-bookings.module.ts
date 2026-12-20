import { Alerts } from './alerts';
import { Community } from './community';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MyBookingsController } from './my-bookings.controller';
import { MyBookingsService } from './my-bookings.service';

@Module({ imports: [AuthModule], controllers: [Community, MyBookingsController], providers: [Alerts, MyBookingsService] })
export class MyBookingsModule {}
