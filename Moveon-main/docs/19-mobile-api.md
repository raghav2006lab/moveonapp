# Mobile app and the server

## Connect it
1. Copy `apps/mobile/.env.example` to `apps/mobile/.env`.
2. Set `EXPO_PUBLIC_API_URL` to your server, using your computer's network address (for example `http://192.168.1.20:3000`). A phone cannot reach `localhost`.
3. Run `npm install` again (this adds `expo-secure-store`), then `npm run start --workspace @moveon/mobile`.

With the address left empty the app runs in **demo mode**: sample data, no sign in, nothing is sent anywhere.

## What works now
- Sign in with a mobile number and a 6-digit code (`POST /auth/otp/request` and `/auth/otp/verify`). The login is kept in the phone's secure storage and dropped when it expires or the server rejects it.
- One place for all server calls, `src/api/client.ts`: 15-second limit, friendly errors for no connection, too many tries and server problems.
- Profile shows whether the app is connected, and has Sign out.

## Still demo data
Home, Explore, Bookings, Publish and the Profile documents list still show sample data. Each gets connected to the server one screen at a time.

## Check this when you first run it
The sign-in call expects the server to answer with a `token` field. If sign in fails after a correct code, tell me what the server returns.
