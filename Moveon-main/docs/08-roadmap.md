# Roadmap & Open Items

## Done (this repo)
- Business rules, roles, category specs, safety, design system
- Design tokens, shared fee + cashback engine with tests
- PostgreSQL schema with separate ledgers and fraud guards
- NestJS booking lifecycle, seat locking, cashback crediting
- Expo mobile scaffold (home, publish fee preview, bookings, profile)
- Next.js admin scaffold
- Docker, docker-compose, CI template

## Next
1. Auth: mobile OTP, JWT, RBAC guards (booking complete/cancel endpoints are currently unguarded — **must be protected before any deployment**).
2. Search & route matching (PostGIS), listing CRUD per category.
3. Payment gateway integration + webhook signature verification + split settlement.
4. Bus: seat layout editor, operator dashboard, QR e-ticket.
5. Live tracking (WebSockets + Redis), chat, SOS, trip OTP.
6. Document upload (S3 presigned), verification review workflow.
7. Mobile: search results, map, checkout, live tracking, onboarding, animations (reduced-motion aware).
8. Admin: real data tables, confirmations, audit log viewer.
9. Legal review per state/city before launch (carpool vs commercial, bike pool, aggregator rules, GST).
