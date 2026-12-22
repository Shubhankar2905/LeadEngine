# Notifications and recovery

Lead allocation now writes one `Notification` row per `LeadAssignment` inside its existing serializable transaction. The unique assignment ID prevents duplicate outbox records. After the response, Next.js attempts notification delivery; the assignment and quota are already committed. If delivery is interrupted, the pending notification remains available for recovery.

## Email modes

`NOTIFICATION_EMAIL_MODE=simulate` records simulated successful notifications without making external calls (useful with the seeded `example.com` provider addresses). `NOTIFICATION_EMAIL_MODE=fail` simulates a delivery failure. To test recovery, submit an enquiry in fail mode, switch to simulate mode, restart the server if needed, then retry its failed notifications. Simulated success is recorded as SENT; it does not send real mail, and changing modes does not resend existing SENT records.

For real email set `NOTIFICATION_EMAIL_MODE=resend` (the default when unset), `RESEND_API_KEY` (sending permission), and `NOTIFICATION_FROM_EMAIL` (verified sender). Set provider emails to controlled valid recipients before sending. The service sends a plain-text enquiry notification without customer phone numbers or descriptions. No credentials are exposed to the browser. A successful API response means accepted by the email provider, not guaranteed inbox delivery.

The service uses an atomic two-minute lease on PENDING notifications, incrementing `retryCount` for every attempt (including the first). FAILED notifications are immediately retryable. SENT notifications are skipped. A stale lease is recoverable following an interrupted process, and the email request uses a stable notification-specific Resend idempotency key. Resend retains its keys for 24 hours; exactly-once external delivery cannot be guaranteed if email succeeds but the database update fails and recovery occurs after that window. Lead assignments are never duplicated.

Resend references: https://resend.com/docs/api-reference/emails/send-email and https://resend.com/docs/dashboard/emails/idempotency-keys.

## Protected recovery API

Set `RECOVERY_ADMIN_TOKEN` to a strong, random secret in the server environment. The API requires `Authorization: Bearer <token>` and fails closed when unconfigured. Never publish the token or use a `NEXT_PUBLIC_*` variable for it. An authorized test panel may accept the token from its operator; the browser must not have a preloaded secret.

- `GET /api/recovery`: returns up to 50 pending leads and 50 pending/failed notifications, including reasons, references and attempt counts.
- `POST /api/recovery`: send `{ "action": "retry-allocations", "leadId": "<lead ID>" }` to retry one existing lead, or omit the ID to retry a batch of pending leads. Already-allocated leads preserve their assignments and quota and backfill missing outbox records if explicitly retried.
- `POST /api/recovery`: send `{ "action": "retry-notifications", "notificationId": "<notification ID>" }` to retry one notification, or omit the ID to retry pending/failed notifications in a batch.

Both actions accept optional `limit` from 1 to 5 (default 5). Results include individual statuses and failure reasons. Retrying a pending lead reuses the allocation engine rather than creating a new enquiry. Successful recovery allocation schedules its notifications after the response. An authorized operator can manually retry interrupted or failed jobs; there is no periodic background scheduler yet.

## Tests

Run `npx --no-install tsx --test tests/recovery.test.ts`. Unit tests use simulated database transactions and delivery functions; real database concurrency and mail delivery should be checked separately.
