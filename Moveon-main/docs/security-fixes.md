# Security fixes

## 1. Sign-in (OTP) and JWT secret  (commit: auth hardening)

**JWT secret**
- The server now refuses to start unless `JWT_SECRET` is a random value of at least 32 characters (`openssl rand -base64 48`).
- The old behaviour used a publicly known fallback secret whenever `NODE_ENV` was not exactly `production`, so a forgotten setting meant anyone could forge an admin token. The insecure fallback is now allowed only when `NODE_ENV` is explicitly `development` or `test`.
- **Local run:** set `NODE_ENV=development` (and ideally a real `JWT_SECRET`) in your `.env`, otherwise the API will stop at boot with a clear message. That is intentional.
- Tokens with a valid signature but a malformed payload are rejected.

**OTP limits**
- Attempts are claimed atomically before the code is compared. Before, many simultaneous guesses could all pass the attempt check.
- 5 attempts per code, and 10 wrong/used attempts per phone per hour across all codes, so requesting fresh codes no longer resets the guess budget.
- 30 s cooldown between requests per phone, 5 requests per phone per hour.
- Per-IP limit (default 30 requests/hour, `OTP_MAX_PER_IP_HOUR`, set 0 to turn off) against SMS pumping. It is skipped for private/loopback addresses so a proxy cannot lock everybody out. Behind a proxy you control, set `TRUST_PROXY=true` so the real client IP (last `X-Forwarded-For` entry) is used.
- A code works once; a successful login retires all older live codes for that phone.

**Phone numbers**
- Every spelling of a number maps to one account (`+91XXXXXXXXXX`). A bare 10-digit number starting 6-9 is treated as Indian. Before, `9876543210` and `+919876543210` were two accounts (and two "first ride" cashbacks).
- Existing test users stored in another format will get a fresh account on next login. Fine for demo data; normalise `users.phone` before any real launch.

**Known trade-offs**
- Someone can burn a victim's 10 attempts/hour and block that number's login for up to an hour. Acceptable for now; add device binding or a CAPTCHA later.
- Token lifetime is 7 days and roles are copied into the token at login, so a ban or role change applies after the token expires. Re-check status on each request (or shorten the lifetime) before launch.
- Old `otp_codes` rows are never deleted. Add a cleanup job.
