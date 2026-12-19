import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BookingsModule } from '../bookings/bookings.module';
import { DisputesAdminController, DisputesController } from './disputes.controllers';
import { DisputesService } from './disputes.service';

@Module({
  imports: [AuthModule, BookingsModule],
  controllers: [DisputesController, DisputesAdminController],
  providers: [DisputesService],
})
export class DisputesModule {}
