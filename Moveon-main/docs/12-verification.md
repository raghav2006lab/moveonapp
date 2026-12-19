# Verification & Documents

**A verified badge means MoveOn staff reviewed the uploaded documents. It is not a legal approval of any permit or licence.** The API returns this notice with every verification status so the apps cannot present an upload as an approval.

## Flow
1. `POST /verification/vehicles` registers a vehicle (status `NOT_SUBMITTED`). Bus companies use `POST /verification/bus-operator`.
2. `POST /verification/documents` returns a presigned upload URL. Accepts JPG/PNG/PDF up to 5 MB. Licence, insurance and permit need the expiry date shown on the document. The document stays `NOT_SUBMITTED` and invisible to reviewers.
3. `POST /verification/requests` submits a role for review. It fails with a list of problems if a required document is missing, rejected, expired, or was never received by storage. On success the documents and role become `PENDING`. **Nothing is granted.**
4. Staff (`ADMIN` or `VERIFICATION_STAFF`) open `GET /admin/verification/requests/:id` (document links last 5 minutes), review each document (`POST /admin/verification/documents/:id/review`), then decide (`POST /admin/verification/requests/:id/decision`).
5. `GET /verification/status` shows roles, requests, latest document per type, rejection reasons and documents expiring within 30 days.

## Required documents per role
| Role | Documents | Vehicle |
|------|-----------|---------|
| Car pool / office commute publisher | ID, licence, RC, insurance | private |
| Bike pool publisher | ID, licence, RC, insurance | private |
| Taxi driver | ID, licence, RC, insurance, permit | commercial |
| Bus operator | ID, permit | none (company row) |

The vehicle's commercial flag must match the role, mirroring the publish-time rule in listings.

## Rules enforced in code
- A request can be `VERIFIED` only if every required document was individually `VERIFIED` and is unexpired.
- Reviewers cannot review their own documents or request.
- Rejections need a written reason (documents 10-500 characters, requests 10+).
- Every document review and decision is written to `audit_logs`.
- One open request per user and role (partial unique index).
- Files live in a private bucket under `kyc/<userId>/<documentId>`. The API stores no ID numbers.
- `DevStorageProvider` refuses to run in production, so fake upload URLs cannot reach real users.

## Expiry
`POST /admin/verification/jobs/expire-documents` (ADMIN only) marks verified documents past their expiry `EXPIRED`, suspends every role that depends on that document type, and notifies the user. Conservative by design. Wire it to a daily scheduler. Already-scheduled listings stay, but the publisher stops counting as verified in search and cannot publish new listings.

## Things to know
- Roles are placed in the JWT at sign-in, so a newly approved publisher must sign in again. The approval notification says so. Publishing itself reads the role from the database, not the token.
- Search ranks `verified` from the database, so expired or suspended publishers drop out of verified-only results immediately.

## Not yet built
- Real S3 provider and a malware/content scan on upload.
- Staff tooling in the admin app (the API is ready).
- A database trigger that refuses `VERIFIED` on publisher roles without an approved request (recommended hardening once seed data is reviewed).
- Automated licence/RC lookups against government APIs (needs the right approvals).
