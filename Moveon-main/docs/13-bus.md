# Bus operator tools

All routes need login. Operator routes check in the database that the caller owns a VERIFIED operator.

| Route | Who | Purpose |
|---|---|---|
| `POST/GET /bus/operators/:id/layouts` | operator | Create and list seat layouts |
| `POST /bus/listings/:id/layout` | operator | Attach a layout (labels must match the listing) |
| `GET /bus/listings/:id/seats` | any user | Seat map and availability |
| `POST /bus/listings/:id/seats/block` | operator | Take free seats off sale or return them |
| `GET /bus/listings/:id/manifest` | operator | Paid passengers, seats, boarding state |
| `GET /bus/tickets/:bookingId` | passenger | E-ticket with the signed `qr` string |
| `POST /bus/listings/:id/board` | operator | Scan the QR at boarding (3h before to 24h after departure) |

Set `TICKET_SECRET` (16+ characters). A built-in secret is used only when `NODE_ENV` is `development` or `test`.

If a payment arrives after its seats were taken, the booking is cancelled and the payment refunded.

## Not yet built
- QR drawing and scanning screens in the mobile app.
