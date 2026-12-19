# Architecture

```
 Mobile (Expo)      Admin (Next.js)
      \                 /
       \               /
        NestJS API (modular monolith)
  auth | users | verification | vehicles | carpool | taxi | bus | bike | commute
  search/matching | bookings | seats | payments | cashback | wallet | fees
  settlements | refunds | notifications | chat | tracking | ratings | reports
  disputes | fraud | admin | analytics
        |            |            |
    PostgreSQL     Redis        SQS (jobs)
   (ledgers)   (cache, realtime)   S3 (documents)
```

## Principles
- Modular monolith first; clear module boundaries so modules can be extracted later.
- Kafka only when scale justifies it.
- Payment gateway with marketplace split settlement; platform does not hold customer funds independently.
- Idempotency keys on payments, ledger postings and bookings.
- Webhooks are idempotent (duplicate gateway callbacks are safe).
- Secrets only via environment / AWS Secrets Manager. Never commit real keys.

## Deployment (cost-efficient start)
Single-city launch: one ECS/Fargate service for the API, RDS PostgreSQL (automated backups), ElastiCache Redis, S3 for documents, SQS for jobs, CloudWatch for logs/monitoring. CI/CD via GitHub Actions. Scale horizontally as usage grows.
