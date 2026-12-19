import { Module } from '@nestjs/common';
import { ListingsService } from './listings.service';
import { SearchService } from './search.service';
import { ListingsController } from './listings.controller';
import { PlatformFeesModule } from '../platform-fees/platform-fees.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [PlatformFeesModule, AuthModule],
  providers: [ListingsService, SearchService],
  controllers: [ListingsController],
  exports: [ListingsService, SearchService],
})
export class ListingsModule {}
