import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { SettlementsModule } from '../settlements/settlements.module';
import { BookingsModule } from '../bookings/bookings.module';
import { AuthModule } from '../auth/auth.module';

@Module({ imports: [SettlementsModule, BookingsModule, AuthModule], controllers: [AdminController] })
export class AdminModule {}
