# Mobile booking and payment

## Server
New: `GET /my/bookings` and `GET /my/bookings/:id` (only your own bookings). They return the booking, payment and journey statuses separately, the amounts, bus seat labels and the latest refund. Nothing to migrate.

## App flow
1. **Results**: tap a ride.
2. **Your ride**: choose seats (a counter, or a seat map for buses), optionally use cashback, tap Book and pay. The app never sends a price. The server works it out from the listing and returns the amount.
3. **Booking**: shows three separate statuses (booking, payment, journey) and the amounts. A new booking opens straight into payment. If payment fails or is cancelled you can Pay again. You can cancel before the journey starts: a paid booking gets a full refund.
4. **Bookings tab**: your real bookings, newest journey first. In demo mode it still shows the sample booking.

The app sends a fresh request key for each different order and reuses it for the same order, so a repeat tap or a network retry cannot book twice.

## API SLOT: payment gateway
`src/payments.ts`. Until a launcher is written, the Booking screen says payments are not connected and the booking stays unpaid. The seat is released by the server after a short time.

After a payment the app waits up to about two minutes for the server's own confirmation (the signed callback from the gateway). It never marks a booking paid by itself.

## Not built yet
- Booking a whole vehicle.
- Taxes and discount codes (the server charges the ticket price only).
- Trip OTP, live tracking, chat and SOS on the booking screen.
- Rating the driver after the journey.
- Showing the cashback balance before booking.
