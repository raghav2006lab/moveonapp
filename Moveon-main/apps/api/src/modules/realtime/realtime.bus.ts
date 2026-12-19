import { Observable, Subject } from 'rxjs';

/**
 * Fan-out of live events (location updates, chat messages) to connected clients.
 *
 * SLOT: production with more than one API instance MUST replace InMemoryRealtimeBus with a Redis pub/sub
 * implementation of this interface (Redis is already in the architecture). Nothing else needs to change.
 */
export interface RealtimeBus {
  publish(channel: string, payload: unknown): void;
  subscribe<T = unknown>(channel: string): Observable<T>;
}
export const REALTIME_BUS = 'REALTIME_BUS';

/** Single-process dev implementation. Events do not cross API instances. */
export class InMemoryRealtimeBus implements RealtimeBus {
  private channels = new Map<string, Subject<unknown>>();
  private counts = new Map<string, number>();

  publish(channel: string, payload: unknown) {
    this.channels.get(channel)?.next(payload);
  }

  subscribe<T = unknown>(channel: string): Observable<T> {
    return new Observable<T>((sub) => {
      let s = this.channels.get(channel);
      if (!s) { s = new Subject<unknown>(); this.channels.set(channel, s); }
      const inner = s.subscribe({ next: (v) => sub.next(v as T) });
      this.counts.set(channel, (this.counts.get(channel) ?? 0) + 1);
      return () => {
        inner.unsubscribe();
        const n = (this.counts.get(channel) ?? 1) - 1;
        if (n <= 0) { this.counts.delete(channel); this.channels.delete(channel); } else this.counts.set(channel, n);
      };
    });
  }
}
