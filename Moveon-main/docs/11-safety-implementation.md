# Safety & Trust — Implementation

## Trip OTP (verified completion)
- Passenger sees a 4-digit OTP (`GET /trips/:bookingId/otp`, only within 3h of departure, only when paid + confirmed).
- Publisher/operator enters it (`POST /trips/:bookingId/verify-otp`). 5 wrong attempts lock it.
- **Database trigger** `enforce_completion_rules` refuses to set a booking to `COMPLETED` unless payment is `SUCCESS` **and** pickup/OTP was verified. Cashback and settlement run only inside completion, so they inherit this guarantee even if application code has a bug.

## SOS
`POST /safety/sos` records the event, queues SMS to the user's trusted contacts (via the `outbox_messages` table, sent by a worker), and alerts support staff. The response gives emergency guidance, including calling **112**. MoveOn does **not** claim to have contacted police.

## Trip sharing
`POST /safety/share` returns an expiring link. Only a hash of the token is stored. `GET /t/:token` shows a minimal view (route, status, vehicle number, driver name) — no phone numbers or exact location until live tracking ships with access controls.

## Reports, investigation, appeals
`RECEIVED → EVIDENCE_COLLECTION → INVESTIGATING → (TEMP_RESTRICTED) → ACTION_TAKEN | DISMISSED`, plus user `APPEALED`.
- Passengers can report suspected commercial activity on a car-pool listing (`SUSPECTED_COMMERCIAL`).
- `ACTION_TAKEN` needs ≥1 piece of evidence and a ≥20-char decision note.
- Restrictions are **temporary (1–14 days)** and only block *new listings* (DB trigger). Nothing in this flow permanently bans a user on an unverified allegation.
- Every transition is audit-logged. Duplicate reports within 24h are rejected.

## Blocks & reviews
Blocked users are hidden from each other in search. Reviews only after a `COMPLETED` booking, once per party.

## Not yet built
Live location sharing with access controls, masked calling, in-app chat moderation, an outbox worker that actually sends SMS, document-expiry enforcement.
