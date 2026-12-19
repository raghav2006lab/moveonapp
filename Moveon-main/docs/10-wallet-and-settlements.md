# Wallet, Cashback Redemption & Settlements

## Wallet
Balance = sum of `WALLET` ledger entries for the user (credits − debits). There is no mutable balance column to tamper with.

- **Earn:** ₹100 credited only by `CashbackService` after payment SUCCESS + verified completion.
- **Apply:** `applyCashback: true` at checkout reserves wallet funds (row-locked so concurrent checkouts can't double-spend). The passenger pays less; the publisher still earns on the full listed amount (cashback is platform-funded marketing spend, booked in `CASHBACK_EXPENSE`).
- **Restore:** cancelled/expired bookings give the reserved cashback back (idempotent).
- At least ₹1 is always payable (gateways reject zero-amount orders).

## Settlements
`PENDING` (completed, in hold period, default 24h via `SETTLEMENT_HOLD_HOURS`) → `AVAILABLE` → `PAID`.

- `GET /earnings/summary` — gross, platform fees, net, pending / available / paid, 12-month series.
- `GET /earnings/settlements` — itemised settlements with payout reference.
- `POST /admin/settlements/release-due`, `POST /admin/settlements/pay` (ADMIN only). A payout covers one payee; `payouts.reference` is UNIQUE so the same transfer can't be recorded twice; every payout writes an audit log.
- `POST /admin/jobs/expire-stale-bookings` cancels unpaid bookings older than `STALE_UNPAID_MINUTES` (default 15). Wire to a scheduler / SQS later.

> With a marketplace payment gateway, the gateway may split and transfer funds itself. In that case `markPaid` records the transfer reference reported by the gateway rather than moving money.

## Known gaps
- Disputes should block settlement release (disputes module pending).
- Cashback expiry job pending (campaign `expiry_days` is stored but not yet enforced).
- GST/tax calculation is a placeholder (`taxes = 0`).
