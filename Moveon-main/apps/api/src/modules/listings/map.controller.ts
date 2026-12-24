import {
  Controller,
  UseGuards,
  Post,
  Body,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards';

@Controller('map')
@UseGuards(JwtAuthGuard)
export class MapController {
  @Post() async map(@Body() b: { lat: number; lng: number; zoom: number }) {
    if (
      !b ||
      ![b.lat, b.lng, b.zoom].every(Number.isFinite) ||
      Math.abs(b.lat) > 85 ||
      Math.abs(b.lng) > 180 ||
      !Number.isInteger(b.zoom) ||
      b.zoom < 3 ||
      b.zoom > 18
    )
      throw new BadRequestException('Invalid map position');
    const token = process.env.MAPBOX_TOKEN;
    if (!token) throw new ServiceUnavailableException('Map unavailable');
    try {
      const url =
        'https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/' +
        [b.lng, b.lat, b.zoom].join(',') +
        '/512x512?access_token=' +
        encodeURIComponent(token);
      const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw Error();
      return { image: 'data:image/png;base64,' + Buffer.from(await response.arrayBuffer()).toString('base64') };
    } catch {
      throw new ServiceUnavailableException('Map unavailable. Retry or choose a city.');
    }
  }
}
