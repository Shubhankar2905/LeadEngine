# LeadEngine

LeadEngine is a working mini-version of a service enquiry and automatic lead distribution platform, built for the BookMyPack/Prowider full-stack practical assignment. A customer submits an enquiry; the system allocates it to three eligible providers based on mandatory provider rules, monthly quota and persistent rotation. The common demo dashboard shows assignments and quota usage without manual refresh.

## Demo

- Repository: [LeadEngine on GitHub](https://github.com/Shubhankar2905/LeadEngine)
- Local application: http://localhost:3000
- Live demo URL: **pending deployment**. Add the verified deployment URL here when publishing the project.
- Testing panel: `/test-tools`. Access is restricted by the server's `RECOVERY_ADMIN_TOKEN`; share it privately with the evaluator, never in the public README.

| Page | Purpose |
| --- | --- |
| `/` | Landing page and navigation |
| `/request-service` | Public customer enquiry form |
| `/dashboard` | Common demonstration dashboard for all providers |
| `/test-tools` | Protected lead generation, callback and recovery tests |

## Features

- Client and server Zod validation and database-level duplicate enquiry prevention.
- Three seeded services, eight seeded providers, and a baseline monthly quota of ten leads per provider.
- Mandatory provider rules, persistent round-robin selection, atomic allocation and quota updates.
- Pending allocations with recorded reasons when capacity or required providers are unavailable.
- Provider dashboard with search, service filtering, per-provider pagination and polling approximately every five seconds after each completed response.
- Subscription and payment simulation using server-verified HMAC-SHA256 webhooks and idempotent event processing.
- Transactional notification outbox, simulated or real email delivery, recorded failures and manual recovery.
- Protected testing panel for single/10/20 concurrent submissions, webhook scenarios and retry operations.

## Technology stack

Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/Base UI, Zod, Prisma 7, PostgreSQL (Neon-compatible), Node.js crypto, and optional Resend email delivery. All important state is stored in PostgreSQL.

## Installation

Prerequisites: Git, Node.js 24 (tested locally with 24.21), npm and a dedicated PostgreSQL database. A Neon database can be used for development and the demo.

```bash
git clone https://github.com/Shubhankar2905/LeadEngine.git
cd LeadEngine
npm ci
```

Copy `.env.example` to `.env` (PowerShell: `Copy-Item .env.example .env`; Unix shell: `cp .env.example .env`). Do not overwrite an existing configured environment.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL runtime connection, preferably pooled on Neon |
| `DIRECT_URL` | Optional | Direct connection to the same database for Prisma CLI migrations |
| `PAYMENT_WEBHOOK_SECRET` | For payment tests | Private HMAC signing and verification secret |
| `RECOVERY_ADMIN_TOKEN` | For test tools | Private bearer token for protected operations |
| `NOTIFICATION_EMAIL_MODE` | Recommended | Set to `simulate` for the demo, `fail` to test failures, or `resend` for real delivery |
| `RESEND_API_KEY` | Real email only | Server-side sending API key |
| `NOTIFICATION_FROM_EMAIL` | Real email only | Verified sender email |

Generate two different random secrets privately:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Run the command twice and put the two values in `.env`. Never expose secrets through `NEXT_PUBLIC_*` variables or commit `.env`.

Initialize the dedicated database:

```bash
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

The migration applies the committed schema; the seed upserts services, providers, provider-service rules and rotation cursors without deleting existing enquiries. Re-seeding does not reset an existing provider's used quota. All Prisma commands use the project-specific `prisma7.config.ts`.

Open http://localhost:3000. For Prisma Studio, run `npx prisma studio --config prisma7.config.ts`.

## Allocation rules

| Service | Mandatory | Optional | Optional selected |
| --- | --- | --- | ---: |
| Service 1 | Provider 1 | Providers 2, 3, 4 | 2 |
| Service 2 | Provider 5 | Providers 6, 7, 8 | 2 |
| Service 3 | Providers 1, 4 | Providers 2, 3, 5, 6, 7, 8 | 1 |

Each allocation assigns exactly three distinct providers or stays pending. Provider eligibility, monthly quota and rotation are stored in PostgreSQL. Quota rollover uses UTC calendar-month boundaries. See [database design and allocation architecture](docs/architecture.md) for transaction and concurrency details.

## API overview

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/services` | Available services |
| POST | `/api/leads` | Create an enquiry and attempt allocation |
| GET | `/api/providers` | Provider quota and paginated assignments |
| POST | `/api/subscribe` | Create or reuse a pending payment |
| POST | `/api/webhook/payment-success` | Verified success or failure callback |
| GET / POST | `/api/recovery` | Protected recovery listing and retry |
| GET / POST | `/api/test-tools` | Protected testing state and operations |

See [API reference](docs/api.md) for request/response examples.

## Tests and validation

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

The automated tests cover payment signing/idempotency, notification retry, allocation replay, concurrent simulated requests and testing-panel authorization. They substitute database or handler dependencies; they are not proof of live PostgreSQL concurrency or actual email delivery. Follow the [manual testing guide](docs/testing.md) against a dedicated database before submitting.

## Documentation

- [Database design, allocation and concurrency](docs/architecture.md)
- [Complete API reference](docs/api.md)
- [Payment webhook security](docs/payment-api.md)
- [Notification recovery](docs/recovery-api.md)
- [Protected testing panel](docs/test-tools.md)
- [Testing and demo checklist](docs/testing.md)
- [Deployment and submission](docs/deployment.md)

## Scope and limitations

This is an assignment/demo, not a production multi-tenant platform. The dashboard is common and publicly accessible for evaluation, and masks mobile numbers; customer-specific access control and real provider authentication are outside the current scope. Use synthetic enquiries, not real customer information. Payments are simulated (INR 499 in paise), not real charges. Email simulation is recommended; manual recovery is supported but periodic retry scheduling is not implemented. Real database concurrency, actual email delivery, and the live deployment require separate verification. A remote database can add latency; dashboard queries are not performance-optimized.

## Author

Shubhankar Zodgekar
