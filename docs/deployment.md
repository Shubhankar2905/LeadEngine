# Deployment and submission guide

## Prepare a dedicated database

Create a PostgreSQL database (Neon is compatible) for the evaluation demo. Use the pooled connection as `DATABASE_URL` and, if available, the direct connection to the same database as `DIRECT_URL`. Never point tests at a production database containing real customer data. The Prisma configuration uses the direct URL for CLI operations when provided, while the application and seed script use `DATABASE_URL`.

Install dependencies and configure `.env` using the template. Generate two distinct server-only secrets for payment webhook verification and recovery authorization. Run these commands against the intended demo database:

```bash
npm ci
npm run db:generate
npm run db:migrate
npm run db:seed
npm test
npm run typecheck
npm run build
```

`db:migrate` applies existing committed migrations without resetting the database; `db:seed` upserts the initial services, mappings, providers and cursor records. Do not run a destructive database reset to prepare a demo. If using a new database, seed it once before testing.

## Deploy to Vercel

1. Commit your application source, migrations, documentation, package files and `.env.example`, inspect the diff, and push to the GitHub repository. Never commit `.env`, real keys, connection strings or generated secrets.
2. In Vercel, import the GitHub repository and select the Next.js framework preset. Set the project root to the repository root and Node.js 24.x to match the tested local major version.
3. Set the build command to the default `npm run build`; it explicitly generates the Prisma client before building the app. The generated client is intentionally excluded from version control. Do not configure a destructive migration or seed as a build step.
4. Configure the environment variables for the Production environment (and separately for Preview deployments with an appropriate separate database):

   | Variable | Configuration |
   | --- | --- |
   | `DATABASE_URL` | Pooled PostgreSQL connection |
   | `DIRECT_URL` | Optional direct connection to the same database |
   | `PAYMENT_WEBHOOK_SECRET` | Private randomly generated secret |
   | `RECOVERY_ADMIN_TOKEN` | Different private randomly generated secret |
   | `NOTIFICATION_EMAIL_MODE` | `simulate` for the assignment |

   Only add `RESEND_API_KEY` and `NOTIFICATION_FROM_EMAIL` if intentionally enabling real email delivery with controlled recipients. Do not prefix secrets with `NEXT_PUBLIC_`.
5. Deploy. When the build succeeds, copy the actual live URL and add it to the README. Verify the deployed `/`, `/request-service`, `/dashboard` and `/test-tools` routes; verify unauthorized requests fail, then unlock test tools privately and run the checks in [testing.md](testing.md).

Vercel reference: https://vercel.com/docs/builds/configure-a-build and https://vercel.com/docs/functions/runtimes/node-js/node-js-versions.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Generated Prisma client missing | `npm run db:generate` or confirm the build runs `npm run build` |
| Database connection/schema error | Both URLs point to the same intended database; migrations and seed completed; connection strings have correct SSL options |
| Empty provider/service lists | Run the seed against the correct environment |
| Test tools return 503/401 | Set the recovery token in the deployment environment; redeploy and enter its exact value |
| Webhook test fails configuration | Set the payment secret separately; redeploy |
| Leads remain pending | Check mandatory provider status and current capacity; use recovery after restoring capacity |
| Dashboard slow on first or repeated fetch | Inspect browser Network timing, database cold-start/connection behavior and query count; the current demo does not guarantee a fixed latency |
| Windows Turbopack junction creation fails | A restricted Windows workspace can deny creation of build junctions. Try the normal build outside the restricted environment, or `npm run build -- --webpack` to use the supported fallback. The application uses system fonts so it does not require a Google Fonts download. |

## Submission checklist

- [ ] Complete GitHub repository pushed (including migrations and docs; no secrets).
- [ ] Verified deployed demo URL added to README and supplied to evaluator.
- [ ] Database setup and environment steps documented.
- [ ] API contracts, database design, concurrency and webhook security explained.
- [ ] All automated checks and production build pass in the target environment.
- [ ] Run manual demo checks and record outcomes.
- [ ] Share testing-panel token privately, never in a public repository, video, or screenshot.
- [ ] Provide demo recording if the evaluator requests one.

The repository documentation is prepared for deployment; the actual deployment URL and live verification must be completed by the operator.
