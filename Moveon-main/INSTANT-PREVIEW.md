# Instant pickup preview

Use the existing restricted ride preview API with migration 018 on moveon_uat. Only RidePreviewModule exposes POST /instant. One current trip is stored in PostgreSQL under a row lock. Invalid PIN attempts survive restarts. Expired GPS and trip state are pruned on the next dispatch call. Wallet entries and SOS alerts are simulated.

From apps/mobile set EXPO_PUBLIC_API_URL to that server for both builds. Build the regular preview for the passenger and the driver EAS profile for the driver. The driver slug moveon-driver needs its own EAS project and signing credentials. For local Android builds use a clean checkout without generated native directories for each variant and run EXPO_PUBLIC_APP_VARIANT=driver npx expo run:android for the driver. Leave the variant unset for the regular app. Never reuse the passenger Firebase client file for the driver.

1. Sign in to MoveOn Driver using the designated test driver phone. Go online and grant foreground GPS.
2. Sign in to MoveOn with the other test phone. Open Ride now, select distinct stops with pickup within 5 km of the driver and request a test ride.
3. Accept within two minutes. Check the latest location from the passenger phone. GPS refreshes approximately every five seconds while the driver screen is active and expires after 30 seconds. Opening Maps pauses updates unless optional background GPS is enabled.
4. Enter the passenger PIN on the driver phone and complete the trip. Check both screens. Go offline before signing out.

The nearest eligible driver gets the first offer. Unanswered requests rotate every 30 seconds. The radius expands from 5 to 7 to 10 km at 40-second intervals. Declines exclude that driver for the request. With only one authorized driver the passenger must cancel or wait for expiry after a decline. Multiple candidates are simulated in unit tests. No production dispatch.

Estimates use straight-line kilometres times 1.25, ₹30 plus ₹12/km (minimum ₹50) and 22 km/h. These assumptions exclude traffic and are for testing only. The in-app map follows the last reported driver position and current stop. No route provider is called for estimates.

## Driver earnings simulation

The test driver needs a verified unexpired licence and verified UAT-CAR. These are synthetic preview records. The test dashboard uses integer paise and keeps cumulative totals plus 30 recent entries in the existing instant_trial state. Completing a trip simulates collecting the full fare in cash. Commission defaults to 10% and accrues as due. Simulating settlement clears the due amount without reducing earnings again. A simulated pass deducts its cost from net earnings once and waives fees for rides accepted before expiry. Day, week and month mean 1, 7 and 30 days. No external payments or automatic renewals.

A verified ADMIN can edit defaults in Commissions → Instant ride pricing against the preview API. The two preview phones have no admin privileges by default. Do not grant these automatically. New pricing applies to new requests only. Scheduled non-bus checkout retains its existing 5% rate.

## Vehicle and reward trial

Use the two test phones only. The driver can edit test profile details and check the synthetic licence and vehicle. Never submit real KYC documents. Choose the vehicle while offline, then go online. The passenger must request the same mode within 5 km. Auto and Bike simulate 75% and 55% of the Cab quote using the same approved test car. The offer countdown uses the remaining request time. Local alerts depend on foreground polling, notification permissions and device settings.

Enter TRIAL20 before the first ride to unlock ₹20 on completion for the passenger's next ride. The optional ₹20 welcome discount is consumed on completion. Commission uses discounted cash received. These credits are independent of real referral balances. Submit a single passenger review within the 60-second completion window before requesting another trip.

## Trial operations

A verified ADMIN can use Live test rides to monitor the two trial accounts every five seconds. No test account is elevated automatically. Pausing new work leaves assigned trips intact. The dashboard excludes ride PINs and hides stale coordinates. Admin actions and the 50 most recent test cancellation charges share the existing instant_trial state.

Either participant can send an in-app test alert during pickup or travel. An admin can acknowledge and resolve it. There is no call, SMS, emergency contact notification or guaranteed responder. Test cancellation is free until two minutes after acceptance. Later cancellation requires confirming ₹25 and is waived for trips with a test alert. Admins can waive fees. Test fees are separate from wallet balances.

Only the driver build requests background location. Opt in per assigned trip while online. Stop with the GPS button or sign out. The task uses fresh fixes, expires after four hours and cannot update the server for another or ended trip. OS scheduling, stationary periods, force-stop and permission changes can interrupt updates. Test background switching, permission denial, trip end and logout on physical devices before relying on location updates.

## Planning, offers and sharing

The test passenger can save eight destinations and five scheduled pickup plans. Select once, daily or weekly in India time. Scheduling locks the standard test fare and does not reserve a driver. The preview worker checks every ten seconds while the API is running. App polls also start eligible searches. The trip slot must be free and drivers need fresh GPS. Missed windows are skipped. Recurring plans stay active until cancelled. Removing a series does not cancel an already active ride.

During pickup, either participant can propose a whole-rupee total within 20% of the discounted price. Only the other participant can accept. Settle or dismiss the offer before entering the PIN. An accepted change locks the total. Chat is limited to the assigned pair during pickup and travel. The last eight of up to 40 messages appear on screen. If the assigned driver cancels before departure without a test SOS, a fresh search uses the original price, excludes that driver and clears the previous conversation and PIN. WhatsApp sharing opens a route draft without the PIN or live position.

A verified administrator can set or disable one promo in Live test rides. Codes are 4–16 uppercase letters or digits and discount ₹1–100, leaving a minimum total of ₹1. Each code is consumed on completion only. Promo discounts replace the welcome or invite discount for that ride.

## Fleet testing and provider configuration

The automated acceptance test runs a synthetic passenger and two synthetic drivers with stub OTP, push tickets and payment responses in disposable PostgreSQL. No synthetic numbers are set in shared configuration. Additional isolated preview driver accounts are optional via MOVEON_UAT_EXTRA_DRIVERS (comma-separated, nine maximum). Keep this unset for the original test pair. Never grant synthetic approval to commercial accounts. Changing the roster invalidates preview sessions. One active trip and one passenger are supported. Driver pause still applies fleet-wide.

The scheduler runs only in RidePreviewModule. Set MOVEON_TRIAL_WORKER=off to disable it. It requires a running API and database. Server sleep can miss windows. Push is opt-in with MOVEON_UAT_EXPO_TOKEN on the preview server, EXPO_PUBLIC_EAS_PROJECT_ID and EXPO_PUBLIC_DRIVER_EAS_PROJECT_ID in the respective builds, Android Firebase client configuration and separate Expo credentials. No GPS, PIN or chat contents are sent. Push ticket acceptance is not proof of delivery. Background GPS is still limited to matched trips.

Enable the payment-link preview only with server-side CASHFREE_SANDBOX_ID and CASHFREE_SANDBOX_SECRET. The driver chooses sandbox checkout instead of cash. The passenger opens a test payment link and taps Verify payment. Only an exact server-confirmed paid link completes that ride. The checkout cannot switch to cash mid-payment. Do not use real payment details. A failed checkout stays pending until verified or the test ride expires. No payout or live charge is made.

The full API can expose commercial driver applications via MOVEON_DRIVER_APPLICATIONS=true and configured private S3 storage. This reuses the existing staff review flow for commercial vehicles. This setting does not enable production instant dispatch. Verify storage, staff accounts, upload and expiry policies before accepting documents. Preview and full deployments must remain separate.
