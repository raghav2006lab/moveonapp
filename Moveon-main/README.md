# MoveOn — Next-Generation Mobility Super App

> **Your Journey. Your Way.**

MoveOn is an all-in-one mobility marketplace for India (globally scalable) that brings five mobility experiences into one account:

| # | Category | Who publishes | Platform fee |
|---|----------|---------------|--------------|
| 1 | Personal Car Pool | Private vehicle owners (lawful cost-sharing) | 5% of eligible listed amount |
| 2 | Commercial Taxi | Verified commercial drivers | ₹20 per successfully completed booked seat |
| 3 | Bus Booking | Bus operators | Operator-specific negotiated commission / fixed fee |
| 4 | Bike Pool | Eligible riders (where legally permitted) | 5% of eligible amount |
| 5 | Office & Daily Commute | Commuters / groups | 5% of eligible contribution |

**Welcome cashback:** ₹100, platform-funded, exactly once per eligible user across all categories, credited only after a paid booking is completed and verified.

## Tech stack

| Layer | Choice |
|-------|--------|
| Mobile | React Native + Expo + TypeScript |
| Web admin | Next.js + TypeScript |
| Backend | NestJS (modular monolith) + Node.js + TypeScript |
| Database | PostgreSQL |
| Cache / realtime | Redis |
| Cloud | AWS (SQS for jobs initially; Kafka only when scale justifies) |
| Payments | Marketplace-capable gateway (UPI, cards, net banking) |
| Notifications | Push, SMS, email |

## Repository layout (planned)

```
moveon/
├── docs/            Product, business rules, design system, architecture
├── apps/
│   ├── mobile/      Expo app
│   ├── admin/       Next.js admin dashboard
│   └── api/         NestJS backend
├── packages/
│   ├── shared/      Shared types, constants, fee engine
│   └── design-tokens/
└── infra/           Docker, CI/CD, AWS
```

## Build roadmap

- [x] Step 1 — Repo bootstrap, README
- [ ] Step 2 — Business rules & product spec docs
- [ ] Step 3 — Design system & tokens
- [ ] Step 4 — Monorepo scaffold
- [ ] Step 5 — Shared fee & cashback engine (with tests)
- [ ] Step 6 — Database schema (financial ledgers)
- [ ] Step 7 — Backend modules
- [ ] Step 8 — Mobile app screens
- [ ] Step 9 — Admin dashboard
- [ ] Step 10 — Infra / CI/CD

## Core principles

1. Booking, payment, trip and settlement statuses are **separate**; payment success never implies trip completion.
2. Platform revenue is never the full booking amount; separate ledgers for revenue, cashback, earnings, collections, refunds and adjustments.
3. Cashback is credited only after verified completion; never shown prematurely.
4. Personal carpool stays separate from commercial taxi; verification badges never imply legal approval.
5. Demo data is always clearly labelled as demo data.
