# Outbox worker (SMS, email, push)

Code that needs to send a message writes a row to `outbox_messages` (SOS already does). The worker sends it later, so a slow provider never blocks a request.

- Turn the timer on with `OUTBOX_WORKER=on` (`OUTBOX_INTERVAL_MS`, default 15000, minimum 5000). Admins can also run one batch with `POST /admin/outbox/run` and see counts at `GET /admin/outbox/stats`.
- Up to 5 tries with growing waits. Then the message is marked FAILED with a short reason.
- A message expires after 1 hour by default (`expires_at`) and is then marked FAILED, never sent late.
- Delivery is at-least-once: after a crash a message may be sent twice.
- **Slots:** SMS, email and push each have an empty sender in `modules/outbox/outbox.module.ts`. With no sender, messages stay queued and are never shown as sent.

## Not built yet
- Writing rows for the `notifications` table into push messages (needs device tokens).
- OTP login still sends through the auth module's own SMS provider, not this outbox.
- A cleanup job for old SENT and FAILED rows.
