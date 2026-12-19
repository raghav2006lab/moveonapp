import { Module } from '@nestjs/common';
import { VerificationService } from './verification.service';
import { VerificationAdminService } from './verification-admin.service';
import { VerificationController, VerificationAdminController } from './verification.controllers';
import { DevStorageProvider, STORAGE_PROVIDER } from './storage.provider';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  providers: [VerificationService, VerificationAdminService, { provide: STORAGE_PROVIDER, useClass: DevStorageProvider }],
  controllers: [VerificationController, VerificationAdminController],
  exports: [VerificationService],
})
export class VerificationModule {}
