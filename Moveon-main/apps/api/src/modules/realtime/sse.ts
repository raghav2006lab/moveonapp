import { MessageEvent } from '@nestjs/common';
import { EMPTY, Observable, interval, merge, of } from 'rxjs';
import { map } from 'rxjs/operators';

/**
 * Server-Sent Events wrapper: optional first event, live updates, and a heartbeat so proxies/load balancers
 * do not drop idle connections. Clients that cannot hold a stream can poll the matching snapshot/messages endpoint.
 * (React Native: use an EventSource implementation that supports an Authorization header.)
 */
export function toSse(source: Observable<unknown>, initial?: object | null, heartbeatMs = 25_000): Observable<MessageEvent> {
  const updates = source.pipe(map((data): MessageEvent => ({ type: 'update', data: data as object })));
  const beats = interval(heartbeatMs).pipe(map((): MessageEvent => ({ type: 'ping', data: {} })));
  const first: Observable<MessageEvent> = initial ? of<MessageEvent>({ type: 'update', data: initial }) : EMPTY;
  return merge(first, updates, beats);
}
