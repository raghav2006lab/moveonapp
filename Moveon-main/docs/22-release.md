# Release checks

Run commands from Moveon-main with Node 22. Install dependencies with `npm install` and run `npm run build`, `npm run lint` and `npm test`.

## API and admin

1. Set runtime secrets using apps/api/.env.example as a key list. The API reads the process environment. Use independent random JWT and trip OTP secrets. ADMIN_ORIGIN is the HTTPS admin site origin without a trailing slash. PUBLIC_BASE_URL is the public API origin.
2. Run `npm run check:production -w @moveon/api` against the intended live environment. This checks configuration only. Keep staging on test keys. Configure storage permissions and webhook events as described in guide 21.
3. With DATABASE_URL set, apply migrations using `npx ts-node --project apps/api/tsconfig.json apps/api/db/migrate.ts`. Start with `npm start -w @moveon/api`. Check /health for process status and /health/ready for database access and migration status.
4. Build admin with NEXT_PUBLIC_API_URL pointing to the API. Run `npm start -w @moveon/admin` on a separate service. Use a verified admin account. The realtime event bus is process-local. Keep one API instance until shared event delivery is configured.

## Mobile

The GitHub Actions workflow MoveOn Android preview can be run manually on main. Set repository variables MOVEON_PREVIEW_API_URL and MOVEON_TEST_KEY_ID for a connected test build. With no URL it opens in demo mode. The APK uses Expo's development signing key and must never be submitted to a store.

For Expo builds, link the project to the intended Expo account in apps/mobile. Configure EXPO_PUBLIC_API_URL and the public Razorpay key per environment. Use `eas build --platform android --profile preview` for an internal APK or `eas build --platform ios --profile simulator` for a simulator build. Use the production profile with store signing credentials only after device verification. Keep credentials and native build directories out of Git.

Before rollout, verify both roles on separate devices, location permission denial and stopping, OTP expiry, signed payment and refund callbacks, SMS delivery, document access restrictions, payout reconciliation and incident response. A successful prebuild does not install or launch an app.
