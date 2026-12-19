import { Module } from '@nestjs/common';
import { SettlementsService } from './settlements.service';
import { EarningsController } from './earnings.controller';
import { AuthModule } from '../auth/auth.module';

@Module({ imports: [AuthModule], providers: [SettlementsService], controllers: [EarningsController], exports: [SettlementsService] })
export class SettlementsModule {}
