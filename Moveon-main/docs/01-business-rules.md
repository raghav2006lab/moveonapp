# MoveOn — Business Rules (Source of Truth)

## 1. Platform fees (defaults, admin-configurable)

| Category | Fee rule | Example |
|----------|----------|---------|
| Personal Car Pool | 5% of eligible listed ride amount | Listed ₹600 → fee ₹30 → publisher gets ₹570 |
| Commercial Taxi | ₹20 per successfully completed booked seat | Seat ₹500 → fee ₹20 → driver gets ₹480 |
| Bus | Operator-specific negotiated commission or fixed booking fee. **Never hardcode a universal %.** | Per operator contract |
| Bike Pool | 5% of eligible ride amount (where legal) | Ride ₹200 → fee ₹10 → rider gets ₹190 |
| Office Commute | 5% of eligible ride contribution | Same as car pool |

Fees are configurable by **category, city, vehicle type, operator, promotional campaign**. Changes are audited and **never silently alter already-confirmed bookings** (fee config is snapshotted on the booking).

No fee is charged on cancelled/uncompleted bookings unless a clearly disclosed, lawful cancellation fee applies.

## 2. ₹100 welcome cashback

- One ₹100 reward per eligible user, **once across the entire platform** (not per category).
- Funded by the platform (not driver/operator). Tracked as a **marketing expense**, separate from ride revenue.
- Qualifies: first eligible booking that is **paid + completed + completion verified**.
- Does not qualify: cancelled, refunded, fraudulent, duplicate-account, or self-booking transactions.
- **Never credited at booking or payment time.**

### Cashback states
`NOT_ELIGIBLE → ELIGIBLE → PENDING_COMPLETION → EARNED → USED | EXPIRED | REVERSED`

`REVERSED` applies if the qualifying transaction is later refunded or found fraudulent.

### Flow
1. Home shows ₹100 offer → 2. Booking screen shows eligibility → 3. Passenger pays → 4. Cashback stays **pending** → 5. Publisher/operator confirms completion → 6. Backend verifies payment + completion → 7. Cashback ledger records credit → 8. Notification → 9. Wallet shows ₹100 earned → 10. User can apply to future bookings.

### Admin controls
Enable/disable campaign · reward amount (default ₹100) · minimum booking value · category eligibility · expiry · campaign budget · issued / redeemed / outstanding liability · fraud investigation.

## 3. Independent status dimensions

Booking, payment, trip and settlement statuses are **separate state machines**. Payment success ≠ trip completion.

| Dimension | Values |
|-----------|--------|
| Booking | REQUESTED, CONFIRMED, REJECTED, CANCELLED, NO_SHOW, COMPLETED |
| Payment | PENDING, SUCCESS, FAILED, REFUND_PROCESSING, REFUNDED |
| Trip | SCHEDULED, STARTED, IN_PROGRESS, COMPLETED, CANCELLED |
| Settlement | NOT_DUE, PENDING, AVAILABLE, PAID, ADJUSTED |

## 4. Financial integrity

- Separate ledgers: platform revenue, cashback credits/redemptions, publisher/operator earnings, payment collections, refunds, settlement adjustments.
- Never treat the whole booking amount as platform revenue.
- Prevent: duplicate payments, double booking, seat overbooking, duplicate cashback, duplicate settlements, unauthorised price/wallet changes.
- Use transaction-safe operations, idempotency keys, RBAC.
- Use a compliant payment-gateway marketplace/split-settlement arrangement; the platform does not independently hold or transfer customer funds without required arrangements.

## 5. Legal & compliance guardrails (India)

- Personal carpool = lawful private cost-sharing only; must stay separate from commercial taxi.
- Passengers can report suspected commercial activity in carpool; admin workflow: receive → collect evidence → investigate → temporarily restrict if justified → action → appeal. **No permanent ban on unverified allegations.**
- Bike pool disabled by default in cities where not legally permitted (city-level toggle).
- Document upload / verification badge ≠ legal approval; never show an unverified user as verified.
- Configurable per state/city: MV Act, aggregator rules, permits, insurance, licence, GST, data protection, gateway rules.
- Mock data must be clearly labelled as demo data.
