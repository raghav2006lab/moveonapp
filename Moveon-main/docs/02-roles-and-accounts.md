# Roles & Accounts

One account per user; multiple roles subject to verification.

| Role | Requires verification |
|------|-----------------------|
| Passenger / Booker | Mobile OTP |
| Personal carpool publisher | ID, driving licence, RC, insurance |
| Commercial taxi driver | ID, licence, commercial RC, permit, insurance |
| Bike ride publisher | ID, licence, bike RC, insurance (city must allow) |
| Bus operator | Company onboarding (manual initially) |
| Office commute coordinator | Mobile OTP + group rules |
| Admin | Internal |
| Customer support staff | Internal |
| Verification staff | Internal |

## Verification statuses
`NOT_SUBMITTED · PENDING · VERIFIED · REJECTED · EXPIRED`

Badges must never show "verified" unless status is `VERIFIED`.

## Onboarding flow
Splash → Welcome → Login → Mobile OTP → Email verification → Profile (photo, name, contacts) → City & places → Identity verification → Emergency contact → Payment setup → Terms & privacy consent. Publisher onboarding adds: category selection, documents, vehicle, verification pending/approved/rejected.
