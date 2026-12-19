import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LiveController } from './live.controller';
import { LiveService } from './live.service';
import { MAPS_PROVIDER, NoMapsProvider } from './maps.provider';

@Module({
  imports: [AuthModule],
  controllers: [LiveController],
  providers: [LiveService, { provide: MAPS_PROVIDER, useClass: NoMapsProvider }],
})
export class LiveModule {}
