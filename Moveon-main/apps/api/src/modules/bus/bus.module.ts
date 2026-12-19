import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BusController } from './bus.controller';
import { BusService } from './bus.service';
import { TicketsService } from './tickets.service';

@Module({ imports: [AuthModule], controllers: [BusController], providers: [BusService, TicketsService] })
export class BusModule {}
