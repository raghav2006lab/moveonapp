import { Controller, Post, Body, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards';

import {
  Get,
  Header,
  Param,
  StreamableFile,
  HttpException,
  UseGuards,
  Injectable,
  ExecutionContext,
} from '@nestjs/common';
import { readFileSync } from 'node:fs';
@Injectable()
class MapLimit {
  private windows = new Map<string, { end: number; n: number }>();
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const ip =
      (process.env.TRUST_PROXY === 'true' && req.headers['x-forwarded-for']?.split(',').pop()?.trim()) ||
      req.socket.remoteAddress;
    const tile = req.method === 'GET';
    const key = ip + ':' + tile,
      now = Date.now();
    let slot = this.windows.get(key);
    if (!slot || slot.end <= now) {
      for (const [k, v] of this.windows) if (v.end <= now) this.windows.delete(k);
      slot = { end: now + 60000, n: 0 };
      this.windows.set(key, slot);
    }
    if (++slot.n > (tile ? 480 : 40)) throw new HttpException('Slow down and retry', 429);
    return true;
  }
}
async function mapbox(path: string) {
  const token = process.env.MAPBOX_TOKEN;
  if (!token) throw new ServiceUnavailableException('Map unavailable');
  try {
    const r = await fetch('https://api.mapbox.com/' + path + 'access_token=' + encodeURIComponent(token), {
      signal: AbortSignal.timeout(9000),
    });
    if (r.ok) return r;
  } catch {}
  throw new ServiceUnavailableException('Map unavailable');
}
@Controller('map')
@UseGuards(MapLimit)
export class MapController {
  @Get('leaflet.js')
  @Header('Content-Type', 'application/javascript')
  js() {
    return readFileSync(require.resolve('leaflet/dist/leaflet.js'), 'utf8');
  }
  @Get('leaflet.css')
  @Header('Content-Type', 'text/css')
  css() {
    return readFileSync(require.resolve('leaflet/dist/leaflet.css'), 'utf8');
  }
  @Get('tiles/:z/:x/:y')
  @Header('Cache-Control', 'private, max-age=300')
  async tile(@Param() p: Record<string, string>) {
    const [z, x, y] = [p.z, p.x, p.y].map(Number);
    if (
      ![x, y, z].every(Number.isInteger) ||
      z < 2 ||
      z > 19 ||
      Math.min(x, y) < 0 ||
      Math.max(x, y) >= 2 ** z
    )
      throw new BadRequestException();
    const r = await mapbox('styles/v1/mapbox/streets-v12/tiles/256/' + z + '/' + x + '/' + y + '?');
    return new StreamableFile(Buffer.from(await r.arrayBuffer()), {
      type: r.headers.get('content-type') || 'image/png',
    });
  }
  @Post('reverse')
  async reverse(@Body() b: { lat: number; lng: number }) {
    if (!b || ![b.lat, b.lng].every(Number.isFinite) || Math.abs(b.lat) > 85.05 || Math.abs(b.lng) > 180)
      throw new BadRequestException('Invalid pin');
    // Preserve the exact pin. Nearby features are labels, never replacement coordinates.
    const landmarks=mapbox('v4/mapbox.mapbox-streets-v8/tilequery/'+b.lng+','+b.lat+
      '.json?layers=poi_label,landuse,building&radius=110&limit=20&')
      .then(async r=>{
        const data=await r.json() as {features?:Array<{properties:{name?:string;name_en?:string;tilequery?:{distance:number}}}>};
        return (data.features??[]).flatMap(({properties:p})=>{
          const name=(p.name_en||p.name)?.trim();
          const distance=p.tilequery?.distance;
          return name&&typeof distance==='number'&&distance<=110?[{name:name.slice(0,80),distance}]:[];
        });
      }).catch(()=>[]);
    const r = await mapbox(
      'search/geocode/v6/reverse?latitude=' + b.lat + '&longitude=' + b.lng + '&language=en&',
    ).catch(()=>null);
    const data = r ? await r.json() as {features?: { properties: { full_address?: string; name?: string } }[]} : {};
    const f = data.features?.[0]?.properties;
    const street=(f?.full_address||f?.name||'').slice(0,80);
    const places:Array<{name:string;distance:number}>=await landmarks;
    // OpenStreetMap contributors, University Rose Garden, way 129800534 (ODbL).
    const metres=Math.hypot((b.lat-30.75961)*111195,(b.lng-76.77074)*95500);
    if(metres<=110)places.push({name:'University Rose Garden, Panjab University, Chandigarh',distance:metres});
    places.sort((x,y)=>x.distance-y.distance);
    const near=places[0];
    const address=near&&near.distance<=30?near.name:street;
    const alternatives=Array.from(new Set([...places.map(p=>p.name),street])).filter(s=>s&&s!==address).slice(0,4);
    return {address,alternatives};
  }
  @UseGuards(JwtAuthGuard)
  @Post()
  async map(@Body() b: { lat: number; lng: number; zoom: number }) {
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
      return {
        image: 'data:image/png;base64,' + Buffer.from(await response.arrayBuffer()).toString('base64'),
      };
    } catch {
      throw new ServiceUnavailableException('Map unavailable. Retry or choose a city.');
    }
  }
}
