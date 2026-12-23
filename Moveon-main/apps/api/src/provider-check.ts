import { MapboxRoutingProvider } from './modules/tracking/routing.provider';
import { S3Storage } from './modules/verification/s3.provider';

export async function checkProviders(
  maps = new MapboxRoutingProvider(),
  storage = new S3Storage(),
  env = process.env,
) {
  // Fixed public locations and a reusable object. Never log vendor errors, signed URLs or credentials.
  async function probe(configured: boolean, run: () => Promise<boolean>) {
    if (!configured) return 'MISSING';
    try { return await run() ? 'OK' : 'FAILED'; }
    catch { return 'FAILED'; }
  }
  const [mapbox, s3] = await Promise.all([
    probe(!!env.MAPBOX_TOKEN, async () => {
      const from = { lat: 30.7400, lng: 76.7820 };
      const to = { lat: 30.7220, lng: 76.7670 };
      const [eta, route] = await Promise.all([maps.eta(from, to), maps.route(from, to)]);
      return eta.distanceMeters > 0 && eta.durationSeconds > 0 && route.length >= 2;
    }),
    probe(!!(env.AWS_REGION && env.S3_BUCKET && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY), async () => {
      const key = 'docs/_moveon-check/connection.txt';
      const contentType = 'text/plain';
      const marker = 'MoveOn storage check';
      const upload = await storage.presignUpload({ key, contentType, maxBytes: 64 });
      const form = new FormData();
      for (const [name, value] of Object.entries(upload.fields)) form.append(name, value);
      form.append('file', new Blob([marker], { type: contentType }), 'connection.txt');
      const sent = await fetch(upload.uploadUrl, {
        method: 'POST', body: form, redirect: 'error', signal: AbortSignal.timeout(10000),
      });
      if (!sent.ok) return false;
      const url = await storage.presignDownload(key);
      const read = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
      return read.ok && (await read.text()) === marker;
    }),
  ]);
  return 'MoveOn checks | Mapbox=' + mapbox + ' | S3=' + s3;
}
