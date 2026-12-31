# Instant pickup preview

Use the existing two-account ride preview API on one process. Only RidePreviewModule exposes POST /instant. State is transient. Restarting clears rides. No wallets, payments, notifications or real SOS.

From apps/mobile set EXPO_PUBLIC_API_URL to that server for both builds. Build the regular preview for the passenger and the driver EAS profile for the driver. The driver slug moveon-driver needs its own EAS project and signing credentials. For local Android builds use a clean checkout without generated native directories for each variant and run EXPO_PUBLIC_APP_VARIANT=driver npx expo run:android for the driver. Leave the variant unset for the regular app. Never reuse the passenger Firebase client file for the driver.

1. Sign in to MoveOn Driver using the designated test driver phone. Go online and grant foreground GPS.
2. Sign in to MoveOn with the other test phone. Open Ride now, select distinct stops and request a test ride.
3. Accept within two minutes. Check the latest location from the passenger phone. GPS refreshes approximately every five seconds while the driver screen is active and expires after 30 seconds. Opening external Maps pauses updates.
4. Enter the passenger PIN on the driver phone and complete the trip. Check both screens. Go offline before signing out.

There is one eligible driver. Declining ends the request. No multi-driver matching, background tracking or production dispatch.
