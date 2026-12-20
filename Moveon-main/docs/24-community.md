# Repeat trips, reviews and referrals

Apply migration 014 before rolling out the API. Use signed-in test accounts on a connected mobile build. The offline preview can share a labelled sample ride.

- Save a route on ride details or a booking. Profile → Favourite routes reruns a search using the listing endpoints, category and seat count. Book again starts a fresh search. Select the new departure, seats and fare before paying.
- WhatsApp opens a draft with route and departure in IST. If WhatsApp is unavailable, the phone share menu opens. No booking identifiers, pickup codes or contact details are included.
- After a verified, paid completion, both parties can rate each other once in Profile. For buses the host is the operator account. Recent comments are visible to the recipient. Search ratings only include reviews from passengers.
- ENABLE_REFERRALS=true on the API opens new enrolment. Leave off until funded. Turning it off still honours codes already accepted. A newer account must enter the inviter’s code before making any booking. The inviter receives ₹20 wallet credit once when that friend’s first completed trip is verified, paid at least ₹200 after discounts and hosted independently. Flagged duplicates, matching known devices and demo trips are excluded. Refunds recorded as REFUNDED reverse the credit. Set a campaign budget and monitor credits before a public rollout.

## Push delivery

Set EXPO_PUBLIC_EAS_PROJECT_ID on the mobile build. Supply GOOGLE_SERVICES_JSON as the path to the Android Firebase client configuration via the build environment. Configure FCM v1 and APNs credentials in EAS. Enable Expo push security and set EXPO_ACCESS_TOKEN only on the API. Rebuild after native configuration changes.

Enable notifications on a physical phone in Profile. Confirm a test booking more than 30 minutes ahead. Verify confirmation, reminder, cancellation and completion with two test accounts. The API polls every 15 seconds and retries failed submissions up to four attempts total. Delivery is best effort. Expo ticket acceptance does not confirm handset delivery. Device registrations expire after 90 days. Toggle alerts to re-register. Disable alerts while online before sharing a device. Offline logout may leave generic alerts active.
