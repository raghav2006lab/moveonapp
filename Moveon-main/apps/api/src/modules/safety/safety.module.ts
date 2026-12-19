import { Module } from '@nestjs/common';
import { TripsService } from './trips.service';
import { SafetyService } from './safety.service';
import { ReportsAdminService } from './reports-admin.service';
import { TripsController, SafetyController, ReviewsController, PublicShareController, ReportsAdminController } from './safety.controllers';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  providers: [TripsService, SafetyService, ReportsAdminService],
  controllers: [TripsController, SafetyController, ReviewsController, PublicShareController, ReportsAdminController],
  exports: [TripsService, SafetyService],
})
export class SafetyModule {}
