# Slots for outside APIs

Nothing here calls a real service yet. Keep keys in environment variables, never in the code.

| Service | Where it plugs in | Today |
|---|---|---|
| Maps (ETA) | `modules/live/maps.provider.ts`, `MAPS_API_KEY` | No ETA |
| Payments and refunds | checkout gateway, `RefundGateway`, `PAYMENT_WEBHOOK_SECRET` | Dummy, no money moves |
| SMS (OTP, SOS) | SMS sender; SOS messages wait in `outbox_messages` | Console only, SOS not sent |
| Document storage | verification storage provider | Dev stub, refuses production |
| Push notifications | rows in `notifications` | Stored, not pushed |

## Live tracking and chat
Routes are under `/live`. The app polls them; WebSockets are not built yet.
