import { MapController } from './map.controller';
import { Module } from '@nestjs/common';
import { ListingsService } from './listings.service';
import { SearchService } from './search.service';
import { ListingsController, SearchController,BrowseController } from './listings.controller';
import { PlatformFeesModule } from '../platform-fees/platform-fees.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [PlatformFeesModule, AuthModule],
  providers: [ListingsService, SearchService],
  controllers: [MapController, ListingsController, SearchController,BrowseController],
  exports: [ListingsService, SearchService],
})
export class ListingsModule {}
