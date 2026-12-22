# Testing and demo guide

Work against a dedicated seeded demo database. Set `NOTIFICATION_EMAIL_MODE=simulate`. Test tools create real database records and successful payment simulations change provider quotas; do not use real customer or provider details. Open `/request-service`, `/dashboard` and `/test-tools` in separate tabs. Unlock the panel with the configured recovery token.

## Automated checks

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

The test suite verifies signature validation, payment transitions, idempotency, duplicate notification avoidance, stale claims, simulated failures, allocation retries, concurrent test orchestration and protected UI/API behavior. Transactions and external delivery are simulated in automated tests. The build command generates the Prisma client before invoking Next.js.

## Manual integration checklist

Mark a check only after observing its expected result in the running application.

| Test | Expected result |
| --- | --- |
| Submit valid enquiry | HTTP 201 and a saved lead |
| Repeat mobile + service | HTTP 409; no second lead |
| Same mobile, different service | Accepted as a different enquiry |
| Invalid form (phone, description, missing service) | Validation error, no lead |
| One Service 1 lead | Provider 1 plus two of 2, 3, 4 if sufficient quota |
| One Service 2 lead | Provider 5 plus two of 6, 7, 8 if sufficient quota |
| One Service 3 lead | Providers 1 and 4 plus one eligible optional provider |
| Repeated leads of a service | Optional providers rotate as shown by assignments/cursor |
| Exhaust a mandatory provider's quota | Lead saved pending with reason, no partial assignments |
| Submit 10 and 20 concurrent test leads | Successful allocations have three distinct providers; unavailable capacity produces pending leads; no quota overspend |
| Open two tabs, submit enquiry | Dashboard refreshes data automatically after polling |
| Dashboard search/filter and pagination | Correct matching enquiry rows and page counts |
| Successful payment simulation | Subscription active; quota 10, used quota 0 |
| Failed payment simulation | Payment failed; subscription and quota unchanged |
| Duplicate webhook simulation | Same event and new event ID for finalized payment cannot reset twice |
| Invalid signature simulation | Callback 401; payment stays pending |
| Try test/recovery API without token | 401 (or 503 if secret unconfigured) |
| Notification failure and retry | Lead/assignments remain intact; notification records failure then succeeds on retry |
| Retry pending lead after capacity restored | Allocated if all required providers have capacity; repeats do not increment usage again |
| Restart app | Saved leads, quota, events and cursor persist |

After concurrent tests, inspect the database with `npx prisma studio --config prisma7.config.ts`. Check `Lead` and `LeadAssignment` (exactly three records for allocated leads, zero for pending leads created by normal flow), `Provider` (`usedQuota <= monthlyQuota` in the same current period), `AllocationRotation`, `Payment`, `WebhookEvent`, and `Notification`. Payment resets can change current-period usage; inspect assignment history separately rather than equating all-time assignments with current usage.

## Recovery demonstration

1. With available provider capacity, set `NOTIFICATION_EMAIL_MODE=fail`, restart the application and generate a test lead.
2. Wait for notification processing and refresh test tools. Verify failed notification records, while the lead remains allocated.
3. Change the mode to `simulate`, restart, unlock the panel, and click retry for a failed notification. It should become SENT (simulated, not a real email) with an increased attempt count and no new assignment.
4. For allocation recovery, exhaust required provider quotas using concurrent leads, then use successful payment simulations on the required providers to restore quota. Retry a pending lead. It may still remain pending if another eligible provider lacks capacity.

## Suggested five-minute demo

1. Introduce the enquiry-to-provider workflow on the homepage.
2. Submit one enquiry, show the three providers and automatic dashboard refresh; try the same enquiry again to demonstrate database deduplication.
3. Open protected test tools, generate 10 or 20 leads, and explain pending outcomes and quota limits.
4. Demonstrate successful, failed, duplicate and invalid-signature payment callbacks.
5. Show pending/failed recovery controls, then explain persistent storage and serializable transactions with the README.

## Verification status

Live browser and database integration checks, actual email delivery (if configured), deployment verification and measured load/latency remain manual tasks. Use the table above to record actual results, not assumptions from unit tests.
