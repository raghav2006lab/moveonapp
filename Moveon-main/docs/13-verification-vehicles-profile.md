# Verification, Vehicles & Profile

## Flow
1. User adds a vehicle (`POST /vehicles`) — registration is normalised/validated and globally unique.
2. Upload: `POST /verification/documents/presign` → upload to the returned URL → `POST /verification/documents` with the `storageKey`. Keys are server-generated under `docs/<userId>/`; a user cannot reference someone else's file. Only JPG/PNG/PDF ≤ 8 MB.
3. User requests a role (`POST /verification/roles`): `CARPOOL_PUBLISHER`, `TAXI_DRIVER` or `BIKE_PUBLISHER`. Staff/admin roles can never be self-requested.
4. Staff review (`GET /admin/verification/queue`, `POST /admin/verification/documents/:id/decision`). Rejections need a clear reason; reviewers cannot review their own documents; every decision is audit-logged and notifies the user.
5. The system **recomputes** statuses automatically.

## Required documents
| Role | Personal | Vehicle |
|------|----------|---------|
| Car pool / Office commute publisher | ID, Licence | RC, Insurance (private, non-bike vehicle) |
| Taxi driver | ID, Licence | RC, Insurance, **Permit** (commercial vehicle) |
| Bike publisher | ID, Licence | RC, Insurance (bike) |
| Bus operator | manual onboarding by staff (`POST /operators`, `POST /admin/verification/operators/:id/decision`) | — |

A role is `VERIFIED` only when the latest document of every required type is verified **and unexpired**, and a matching verified vehicle exists. Re-uploading supersedes an older rejected/expired document.

## Expiry
`POST /admin/verification/jobs/expire` (run daily) marks past-expiry documents `EXPIRED`, downgrades vehicle/role status and notifies the user. Because publishing checks the role status, an expired licence or insurance blocks **new** listings. Already-published future listings are not auto-cancelled — decide that policy with ops/legal.

## Important
`VERIFIED` means MoveOn reviewed the documents. It is **not** a legal approval, permit or aggregator licence; the API response says so and the UI must too.

## Profile & trusted contacts
`GET/PATCH /profile` (changing email resets `email_verified`; email verification itself is not built yet) and up to 5 trusted contacts (`/profile/emergency-contacts`) used by SOS.

## Not yet built
Real S3 storage provider (dev stub only), OCR/government-API document checks, email verification, photo upload endpoint.
