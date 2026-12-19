# Live Tracking & Chat

## Live tracking
**Driver / operator (trip owner)**
- `POST /tracking/listings/:id/start` — allowed from 60 min before departure until 12 h after, and only with at least one confirmed, paid passenger. Notifies those passengers.
- `POST /tracking/listings/:id/ping` `{lat, lng, speedKmh?, heading?, accuracyM?, recordedAt?}` — validated ranges; fixes older than 2 min or from the future are refused; pings faster than every 2 s are ignored (`accepted:false`); an implied speed above 250 km/h is rejected as a spoofed or garbled fix.
- `POST /tracking/listings/:id/end`, `GET /tracking/listings/:id` (owner status).

**Passenger**
- `GET /tracking/bookings/:id` — snapshot: `NOT_STARTED | ACTIVE | ENDED`, vehicle position, `stale` flag, target (pickup before OTP verification, destination after), ETA, route points. ETA is withheld when the position is stale or the routing provider is down, and is always labelled `isEstimate` with its `source`.
- `GET /tracking/bookings/:id/stream` — Server-Sent Events (position updates + 25 s heartbeat). Poll the snapshot every ~20-30 s as a fallback.
- `POST /tracking/shares/:bookingId/revoke` — ends any live-share link the user created, immediately.
- `GET /t/:token/live` (public) — minimal position + ETA for someone the trip was shared with, only while the session is active and the sharer's booking is live.

**Privacy rules (enforced in code)**
- Only the trip owner can write. A passenger reads only with a CONFIRMED + paid booking and only while the session is active; unrelated users get 404.
- Passengers receive the latest point only, never history. History is kept for `LOCATION_RETENTION_DAYS` (default 7) for dispute investigation, then purged by `POST /admin/tracking/jobs/purge` (ADMIN; also closes sessions nobody ended after 6 h).
- A user block does **not** disable tracking on a live paid trip: blocking must never reduce safety.

## Chat
- `POST /chats/bookings/:bookingId` opens (or returns) the booking conversation between the passenger and the trip owner. Only for a confirmed/completed **and paid** booking; closes 48 h after departure.
- `GET /chats` inbox with unread counts. `GET|POST /chats/:id/messages` (cursor `after` / `before`), `POST /chats/:id/read`, `GET /chats/:id/stream` (SSE).
- Sends are idempotent via `clientId`, 1-1000 chars, 20 messages/minute/user. Blocking stops messaging in both directions.
- `POST /chats/:id/report` files a `HARASSMENT` report in the existing investigation workflow and attaches a snapshot of the last 20 messages as evidence. Staff cannot otherwise browse chats.
- **Support chat:** `POST /chats/support` starts a conversation (max 3 open); staff see the queue at `GET /admin/chats/support`, `POST /admin/chats/:id/claim`, `POST /admin/chats/:id/close` (audit-logged). Only a claiming agent can read it.
- Notifications for new messages are throttled (one unread CHAT notification per 2 minutes) and never contain message text.

## Slots for outside services (empty on purpose)
| Slot | File | Status |
|------|------|--------|
| Routing / ETA / route geometry | `tracking/routing.provider.ts` (`ROUTING_PROVIDER`) | Dev straight-line estimate, clearly labelled |
| Masked calling | `chat/call-masking.provider.ts` (`CALL_MASKING_PROVIDER`) | Not configured: `POST /calls/bookings/:id` answers **501**; never fakes a number |
| Realtime fan-out | `realtime/realtime.bus.ts` (`REALTIME_BUS`) | In-memory. **Must become Redis pub/sub before running more than one API instance** |
| Push notifications | outbox worker (not built) | Notification rows are written; nothing sends them yet |

## Known gaps
- No API-wide rate limiting yet; the public `/t/:token/live` endpoint needs it before launch (ETAs are cached 20 s per trip to limit provider calls).
- `listings.trip_status` is only moved to `STARTED` by OTP verification; moving it to `COMPLETED` still needs a trip-completion flow. Tracking sessions end by driver action or the purge job.
- Reconnect-with-replay for the location stream (chat has `after` cursors; tracking relies on the snapshot).
- `rxjs` is used directly for streams. It ships with NestJS, but add it to `apps/api/package.json` explicitly.
- Not compiled or run yet. Build and apply migration `007_tracking_chat.sql` before use.
