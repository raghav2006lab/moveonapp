import { S3Storage } from './s3.provider';
import { Module, ServiceUnavailableException } from '@nestjs/common';
import { VerificationService } from './verification.service';
import { VerificationAdminService } from './verification-admin.service';
import { VerificationController, VerificationAdminController } from './verification.controllers';
import { DevStorageProvider, STORAGE_PROVIDER } from './storage.provider';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  providers: [VerificationService, VerificationAdminService, { provide: STORAGE_PROVIDER, useFactory: () => process.env.S3_BUCKET ? new S3Storage() : process.env.NODE_ENV==='test' ? new DevStorageProvider() : {
    async check(){throw new ServiceUnavailableException('Private document storage is unavailable')},
    async presignUpload(){throw new ServiceUnavailableException('Private document storage is unavailable')},
    async presignDownload(){throw new ServiceUnavailableException('Private document storage is unavailable')}
  } }],
  controllers: [VerificationController, VerificationAdminController],
  exports: [VerificationService],
})
export class VerificationModule {}
