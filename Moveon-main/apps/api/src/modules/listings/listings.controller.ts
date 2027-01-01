import { ForbiddenException, Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ListingsService, PublishListingDto } from './listings.service';
import { SearchService, SearchParams } from './search.service';
import { JwtAuthGuard, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

const num = (v?: string) => (v === undefined || v === '' ? undefined : Number(v));

@Controller()
@UseGuards(JwtAuthGuard)
export class ListingsController {
  constructor(private listings: ListingsService) {}

  @Get('listings/options')
  options(@CurrentUser() u: JwtPayload) {
    return this.listings.options(u.sub);
  }

  @Post('listings')
  publish(@CurrentUser() u: JwtPayload, @Body() dto: PublishListingDto) {
    if (!['CAR_POOL', 'TAXI', 'OFFICE_COMMUTE'].includes(dto?.category))
      throw new ForbiddenException('Passengers may publish only carpool and office trips');
    return this.listings.publish(u.sub, dto);
  }

  @Post('operator/listings')
  publishBus(@CurrentUser() u: JwtPayload, @Body() dto: PublishListingDto) {
    if (dto?.category !== 'BUS') throw new ForbiddenException('Bus operators only');
    return this.listings.publish(u.sub, dto);
  }

  @Get('listings/fee-preview')
  feePreview(@Query() q: Record<string, string>) {
    return this.listings.feePreview(
      q.category as any,
      Number(q.amount),
      Number(q.seats ?? 1),
      q.cityId,
      q.vehicleType,
      q.operatorId,
    );
  }
}

@Controller()
@UseGuards(JwtAuthGuard)
export class SearchController {
  constructor(private search: SearchService) {}

  @Post('ride-requests')
  save(@CurrentUser() u: JwtPayload, @Body() b: any) {
    return this.search.watch(u.sub, b);
  }
  @Post('ride-requests/remove')
  remove(@CurrentUser() u: JwtPayload, @Body() b: any) {
    return this.search.remove(u.sub, b?.id);
  }
  @Get('ride-updates')
  updates(@CurrentUser() u: JwtPayload) {
    return this.search.updates(u.sub);
  }

  @Get('ride-summary')
  one(
    @CurrentUser() u: JwtPayload,
    @Query('id') id: string,
    @Query('boarding') start?: string,
    @Query('alighting') end?: string,
  ) {
    return this.search.one(u.sub, id, start, end);
  }
  @Get('explore')
  explore(@CurrentUser() u: JwtPayload, @Query() q: Record<string, string>) {
    return this.search.explore(u.sub, q);
  }

  @Get('search')
  find(@CurrentUser() u: JwtPayload, @Query() q: Record<string, string>) {
    const params = searchParams(q);
    return this.search.search(u.sub, params);
  }
}

@Controller('browse')
export class BrowseController {
  constructor(
    private search: SearchService,
    private listings: ListingsService,
  ) {}
  @Get('listings/options') options() {
    return this.listings.options(null);
  }
  @Get('explore') explore(@Query() q: Record<string, string>) {
    return this.search.explore(null, q);
  }
  @Get('search') find(@Query() q: Record<string, string>) {
    return this.search.search(null, searchParams(q));
  }
}
function searchParams(q: Record<string, string>): SearchParams {
  return {
    ac: q.ac === 'true',
    kind: q.kind,
    weekdays: q.weekdays?.split(',').map(Number),
    category: q.category,
    fromLat: Number(q.fromLat),
    fromLng: Number(q.fromLng),
    toLat: Number(q.toLat),
    toLng: Number(q.toLng),
    startMinute: num(q.startMinute),
    endMinute: num(q.endMinute),
    radiusKm: num(q.radiusKm),
    date: q.date,
    seats: num(q.seats),
    sort: q.sort as any,
    maxPrice: num(q.maxPrice),
    minRating: num(q.minRating),
    verifiedOnly: q.verifiedOnly === 'true',
    limit: num(q.limit),
  };
}
