# MoveOn ride acceptance

## Automated checks

Run these from the workspace containing package.json.

    npm test -w @moveon/api
    npm test -w @moveon/mobile
    npm run lint -w @moveon/mobile
    npm run lint -w @moveon/admin
    npm run build -w @moveon/admin

The API suite starts Nest on loopback with disposable PGlite databases. It exercises OTP with a captured test SMS, staff permissions, publisher verification, five transport categories, reservations, cancellation, private messages, PIN checks, fare changes and cash accounting. It checks all nine roles against the admin, verification and support endpoints. Office commutes use the carpool publisher role. The coordinator account serves as an unrelated user. These tests do not establish that real SMS, payment settlement, emergency delivery or device permissions work.

## Two-phone acceptance

Use the existing restricted service and keep MOVEON_HEALTH_ONLY and MOVEON_SEARCH_PREVIEW true. The passenger uses MOVEON_OTP_TEST_PHONE. Set MOVEON_UAT_DRIVER_PHONE to a second consenting tester's Indian mobile number. Enter it privately on Render. Redeploy. Keep DATABASE_URL pointing at the original neondb database. The API selects moveon_uat at startup and refuses to seed any other database. A separate JWT signing key is derived for the pair. The test car and driver role exist only in that database. Both numbers receive real login codes when requested and may consume SMS credits.

Confirm GET /health reports ride-preview and GET /health/ready reports ready. Build both mobile clients with EXPO_PUBLIC_API_URL pointing to this Render service. Sign in again if an earlier session expires. Check the test banner before starting. Use simulated journeys only. Never transfer money or rely on SOS in this mode.

| Tester | Action | Expected result |
| --- | --- | --- |
| Driver | Publish Delhi to Chandigarh by carpool, 30 minutes from now in IST, two seats at ₹200 each | UAT-CAR appears and the trip is under Profile → My published rides |
| Passenger | Ask the assistant for that route and time, select two seats, review, then confirm | Total ₹400. Only one booking appears on both phones |
| Both | Exchange a message, enable location while stationary and refresh | Message visible on both devices. Passenger sees driver location after sharing |
| Passenger | Open Bookings and tap Show pickup code | Four-digit PIN is visible only to the passenger |
| Driver | Try one wrong code, then the correct one | Wrong code rejected. Correct code permits trip completion |
| Both | Offer a ₹20 increase. Reject it once, then offer again and accept | Total remains ₹400 until accepted, then becomes ₹420 |
| Driver | Complete trip and simulate cash received once | Payment stays pending until confirmation. ₹21 commission recorded once |
| Passenger | On a second trip, cancel before boarding | Seats become searchable again |
| Both | Repeat with network loss and app restart | No duplicate booking or commission. Refresh to reconcile status |

Record the build, device, OS, observed result and failure step. Omit OTPs, exact locations, phone numbers and tokens. Repeat with Android and iOS swapped. Remove MOVEON_UAT_DRIVER_PHONE and redeploy to return to search preview. Test records stay isolated. The same tester pair is required on restart.

## Before public launch

Verify physical-device voice, GPS permission denial, push delivery, WhatsApp share, background behaviour, document upload, accessibility and recovery on a slow network. Verify emergency delivery with controlled recipients, provider payments and refunds in a separate authorised sandbox. Verify staff workflows in the admin UI. These require separate sign-off.
