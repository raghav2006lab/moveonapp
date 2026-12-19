import { Module } from '@nestjs/common';
import { PlatformFeesService } from './platform-fees.service';

@Module({ providers: [PlatformFeesService], exports: [PlatformFeesService] })
export class PlatformFeesModule {}
