# Database & Financial Integrity

Schema: `apps/api/db/001_init.sql`.

| Risk | Guard |
|------|-------|
| Duplicate payment | `payments.gateway_payment_id` UNIQUE + `idempotency_key` UNIQUE |
| Double booking / overbooking | `seats` table, row-level lock (`SELECT ... FOR UPDATE`), `locked_until` TTL |
| Duplicate cashback | UNIQUE (user_id, campaign_id) on `cashback_grants` |
| Duplicate settlement | `settlements.booking_id` UNIQUE |
| Duplicate ledger posting | `ledger_entries.idempotency_key` UNIQUE |
| Ledger tampering | Append-only trigger blocks UPDATE/DELETE |
| Silent fee change on confirmed bookings | `bookings.fee_rule_snapshot` frozen at confirmation |
| Hardcoded bus commission | CHECK: BUS fee rule requires `operator_id` |
| Unaudited admin change | `audit_logs` written on every config/financial change |

## Separate ledgers
`PLATFORM_REVENUE`, `CASHBACK_EXPENSE`, `WALLET`, `PUBLISHER_EARNINGS`, `OPERATOR_EARNINGS`, `PAYMENT_COLLECTION`, `REFUND`, `SETTLEMENT_ADJUSTMENT`.

Platform revenue = sum of platform fees on **completed** bookings only (never the booking total). Cashback is booked to `CASHBACK_EXPENSE` as marketing cost.
