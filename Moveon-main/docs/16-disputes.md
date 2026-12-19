# Disputes

For a problem with a booking that the two sides cannot settle themselves. Apply migration `010_disputes.sql`.

## For users
- `POST /disputes` `{bookingId, kind, details}` opens a dispute. Kinds: NO_SHOW, OVERCHARGED, SERVICE_ISSUE, PAYMENT_ISSUE, CANCELLATION, OTHER.
- Only the passenger or the trip owner of a confirmed, completed, cancelled or no-show booking can open one, within 30 days of the journey. One open dispute per person per booking, at most 5 open at a time.
- `GET /disputes`, `GET /disputes/:id`, `POST /disputes/:id/messages` `{text}`. Both sides see the dispute, the messages meant for them and the final decision. Internal staff notes stay hidden.

## For staff (ADMIN or SUPPORT)
- `GET /admin/disputes` queue, `GET /admin/disputes/:id` full detail, `POST /admin/disputes/:id/claim`, `POST /admin/disputes/:id/note` `{body, visibleToUsers}`.
- `POST /admin/disputes/:id/resolve` `{outcome, note}` with outcome REFUND_FULL, NO_REFUND or MANUAL_FINANCE_REVIEW. A written reason is required, and every decision is audit-logged.
- Staff never see or handle a dispute they are part of. Only the assigned agent (or an admin) can decide.

## Money
- REFUND_FULL cancels a booking that is not completed and starts the normal full refund. It is safe to repeat.
- For a completed journey the driver may already be owed earnings, so use MANUAL_FINANCE_REVIEW. It notifies admins, and nothing moves automatically.

## Not built yet
- Appeals against a decision.
- Automatic reminders for disputes waiting too long.
- Partial refunds.
