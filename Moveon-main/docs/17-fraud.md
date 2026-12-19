# Fraud signals

Apply migration `011_fraud.sql`. A scan looks for patterns and writes **flags** for a person to review. A flag is a reason to look, not proof, and it never blocks, bans or refunds anyone on its own.

## Rules (starting limits are in `fraud.service.ts` and should be tuned with real data)
| Rule | Severity | Meaning |
|---|---|---|
| SELF_BOOKING | HIGH | Someone booked their own trip |
| LINKED_ACCOUNTS_BOOKING | HIGH | Passenger and driver use the same device |
| SHARED_DEVICE | MEDIUM | Several accounts on one device (families can do this) |
| REPEATED_PAIR | MEDIUM | The same two people finished 6+ trips in 30 days (office commutes excluded) |
| BULK_PUBLISHING | MEDIUM | 10+ car or bike pool listings in 24 hours |
| POSSIBLE_COMMERCIAL_USE | MEDIUM | 40+ completed personal car or bike pool bookings in 30 days |
| PAYMENT_FAILURES | LOW | 8+ failed payments in 24 hours (abandoned checkouts count too) |

Each signal is raised once per user (and booking). If staff dismiss it, it is not raised again.

## Staff
- `GET /admin/fraud/flags?status=OPEN&severity=HIGH` (ADMIN or SUPPORT)
- `POST /admin/fraud/flags/:id/review` `{decision: DISMISSED | CONFIRMED, note}` (cannot review a flag about yourself)
- `POST /admin/fraud/scan` (ADMIN). Or set `FRAUD_SCAN=on` to scan every `FRAUD_SCAN_INTERVAL_MIN` minutes (default 60).
- `POST /admin/fraud/users/:id/restrict` `{days: 1-14, reason}` and `/unrestrict` (ADMIN). A restricted account cannot create new listings, enforced by the database. Admins cannot be restricted this way.

## Not built yet
- Confirming a flag does not change anything by itself. Cashback is not reversed automatically.
- No checks at booking time. Everything is found after the fact by the scan.
- Device fingerprints are only as good as what the app sends.
- A way for a restricted user to appeal (they contact support for now).
