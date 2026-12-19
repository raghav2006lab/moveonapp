/**
 * API SLOT: the server address. Set EXPO_PUBLIC_API_URL in apps/mobile/.env (see .env.example).
 * When it is empty the app runs in demo mode: sample data, no login, nothing is sent anywhere.
 */
export const API_URL: string = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
export const API_CONFIGURED = API_URL.length > 0;
