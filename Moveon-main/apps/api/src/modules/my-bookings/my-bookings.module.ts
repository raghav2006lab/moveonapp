import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MyBookingsController } from './my-bookings.controller';
import { MyBookingsService } from './my-bookings.service';

@Module({ imports: [AuthModule], controllers: [MyBookingsController], providers: [MyBookingsService] })
export class MyBookingsModule {}
