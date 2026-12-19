# Mobile booking and payment

## Server
New: `GET /my/bookings` and `GET /my/bookings/:id` (only your own bookings). They return the booking, payment and journey statuses separately, the amounts, bus seat labels and the latest refund. Nothing to migrate.

## App flow
1. **Results**: tap a ride.
2. **Your ride**: choose seats (a counter, or a seat map for buses), optionally use cashback, tap Book and pay. The app never sends a price. The server works it out from the listing and returns the amount.
3. **Booking**: shows three separate statuses (booking, payment, journey) and the amounts. A new booking opens straight into payment. If payment fails or is cancelled you can Pay again. You can cancel before the journey starts: a paid booking gets a full refund.
4. **Bookings tab**: your real bookings, newest journey first. In demo mode it still shows the sample booking.

The app sends a fresh request key for each different order and reuses it for the same order, so a repeat tap or a network retry cannot book twice.

## Razorpay test checkout

Use a native Expo development build with react-native-razorpay installed. Expo Go lacks the native module. Set EXPO_PUBLIC_API_URL and EXPO_PUBLIC_RAZORPAY_KEY_ID in the mobile environment. Configure RAZORPAY_KEY_ID (same rzp_test_ ID), RAZORPAY_KEY_SECRET and PAYMENT_WEBHOOK_SECRET in the API runtime. Keep both secrets server-side. Configure the test webhook for payment.captured at HTTPS /payments/webhook with that webhook secret. Without a key ID the API creates development orders only.

Only signed INR captures matching the stored amount confirm a booking. The test adapter ignores other events. Live payments, refunds and split settlements require further integration. Test cancellation, delayed capture, retries and duplicate callbacks before rollout.

## Passenger and publisher tools

Confirmed bookings expose pickup OTP, the latest tracking snapshot and ride chat. Open chat and tracking refresh every six seconds while focused. SOS records an event on the server without device coordinates. SMS delivery and emergency response are not guaranteed. Publishing uses verified vehicles and supported city centres with local departure times. Each submission creates one departure.

## Admin overview

Set NEXT_PUBLIC_API_URL for the Next.js build. Sign in with a verified admin phone number. The overview uses the existing 30-day analytics endpoint. Other admin pages remain previews.

## Verification

From Moveon-main run npm install, npm test, npm run lint and npm run build. From apps/mobile run npx expo export --platform android --platform ios to check JS bundles. A native build and a configured backend are still required for device testing.
