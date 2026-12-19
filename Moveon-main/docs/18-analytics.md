# Analytics

`GET /admin/analytics/overview?days=30` (ADMIN only, `days` from 1 to 365). No migration needed. Money is in paise and demo data is left out.

Everything comes from one read-only database snapshot, so the totals match the breakdowns.

| Section | What it shows |
|---|---|
| `users` | Total, new in the window, verified publishers, active in the window |
| `bookings` | Totals, completed, cancelled, completed journeys, gross booking value, platform revenue, and a breakdown by category |
| `refunds` | Count and amount by status |
| `cashback` | Earned, used, pending and reversed (all-time), redeemed in the window, and the wallet ledger credits, debits and net |
| `settlements` | Count and net amount by status (all-time) |
| `dailyBookings` | Bookings and gross value per day, up to the last 90 days |

The response also carries a `definitions` block so the dashboard can explain each number.

## Be careful with these
- **Active users** counts people who booked or published in the window. There is no login tracking yet, so this is not a true daily or monthly active user count.
- **Platform revenue** counts the fee recorded when a journey completes, not booking amounts. Cashback is a separate expense and is not subtracted.
- The wallet ledger net is shown as recorded. I could not check how every module posts wallet entries, so reconcile it with a few real test bookings before relying on it.
- Days are cut in the database's time zone.

## Not built yet
- Charts and the dashboard screen itself.
- Revenue by city or operator, and cohort or retention numbers.
