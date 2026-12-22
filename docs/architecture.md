# Database design and allocation architecture

## Application structure

```mermaid
flowchart TD
    Form[Customer enquiry form] --> API[POST /api/leads]
    API --> DB[(PostgreSQL)]
    API --> Allocator[Lead allocation service]
    Allocator --> DB
    Allocator --> Outbox[Notification outbox]
    Outbox --> Email[Email delivery or simulation]
    Dashboard[Provider dashboard] --> Providers[GET /api/providers]
    Providers --> DB
    Tools[Protected test tools] --> API
    Tools --> Payments[Subscription and webhook routes]
    Tools --> Recovery[Recovery routes]
    Payments --> DB
    Recovery --> Allocator
    Recovery --> Outbox
```

The browser uses the Next.js App Router. Route handlers validate input and call services; Prisma with the PostgreSQL adapter persists domain data. The application has no in-memory allocation counter or payment-event registry.

## Data model

```mermaid
erDiagram
    SERVICE ||--o{ PROVIDER_SERVICE : supports
    PROVIDER ||--o{ PROVIDER_SERVICE : offers
    SERVICE ||--o{ LEAD : receives
    SERVICE ||--o| ALLOCATION_ROTATION : tracks
    LEAD ||--o{ LEAD_ASSIGNMENT : has
    PROVIDER ||--o{ LEAD_ASSIGNMENT : receives
    LEAD_ASSIGNMENT ||--o| NOTIFICATION : queues
    PROVIDER ||--o| SUBSCRIPTION : has
    SUBSCRIPTION ||--o{ PAYMENT : records
    PAYMENT ||--o{ WEBHOOK_EVENT : receives
```

| Model | Purpose / important constraints |
| --- | --- |
| `Service` | Unique name; three seeded service types |
| `Provider` | Unique provider number and email; active flag, quota, usage and UTC period boundaries |
| `ProviderService` | Composite primary key `(providerId, serviceId)`; records mandatory vs optional providers |
| `Lead` | Customer name, phone, city, service and description; unique `(mobileNumber, serviceId)`; pending reason and status |
| `LeadAssignment` | Provider-to-lead association, timestamp; unique `(leadId, providerId)`; indexed by provider and assigned time |
| `AllocationRotation` | Exactly one cursor per configured service; persists across restarts |
| `Subscription` | At most one subscription per provider; state and dates |
| `Payment` | Payment amount in paise, currency and pending/success/failed state |
| `WebhookEvent` | Unique event ID, event type, received JSON payload and processed timestamp |
| `Notification` | At most one record per assignment; pending/sent/failed state, attempt count, failure reason and dates |

The migration files and `schema.prisma` contain the actual definitions. Foreign keys retain relationships, unique constraints prevent duplicate business records, and indexes support service lookups, pending recovery and provider assignment queries.

## Lead distribution

| Service | Required providers | Optional pool |
| --- | --- | --- |
| 1 | 1 | 2, 3, 4 (choose 2) |
| 2 | 5 | 6, 7, 8 (choose 2) |
| 3 | 1, 4 | 2, 3, 5, 6, 7, 8 (choose 1) |

1. Validate the enquiry against the Zod schema and ensure the service exists. Insert the lead with `PENDING_ALLOCATION`. PostgreSQL rejects duplicate mobile/service pairs, even during concurrent submissions.
2. Start a serializable allocation transaction, load the lead, its existing assignments, service mappings and service cursor.
3. For providers with expired quota periods, reset used quota to zero and move the period to the current UTC calendar month. Existing assignments are retained. Providers are eligible only if active and below quota.
4. Require all mandatory providers. If any are unavailable, or there are not enough optional providers, record the reason and keep the lead pending without partially assigning it.
5. Sort optional providers by provider number. Starting at the stored cursor, visit the pool circularly, skipping unavailable providers, until enough are selected. The cursor advances by one position after each successful allocation. For Service 1 with all providers available, an initial sequence is (1,2,3), (1,3,4), (1,4,2). Selection depends on current quota and cursor; the example assumes no prior allocations.
6. Atomically increment the selected providers' used quotas with guards for active status, capacity and period. Insert three unique assignments, save the new cursor, mark the lead allocated and queue a notification for each assignment in the same transaction.
7. After commit and the HTTP response, attempt delivery separately. If processing fails, the queued notifications remain recoverable.

## Concurrency and consistency

- **Duplicate enquiries:** the composite database unique constraint, not just frontend validation, enforces deduplication. The route returns HTTP 409 on the unique constraint violation.
- **No partial allocation:** quota changes, assignments, rotation, lead status and outbox rows are one interactive serializable transaction. A failure rolls back those writes. The separately persisted lead stays pending.
- **Quota safety:** guarded `updateMany` writes increment usage only while capacity remains and the provider/period state matches. Concurrent changes trigger conflict handling; the allocator retries retryable conflicts up to three times.
- **Allocation replay:** if the lead is already allocated, return existing assignments instead of incrementing quota or inserting assignments again. The unique assignment constraint adds a second line of protection. Existing incomplete assignments are flagged for review rather than silently replaced.
- **Pending recovery:** authorized recovery calls the same allocation function with the existing lead ID. A lead can remain pending if availability has not changed. Recoverable failure does not mean the lead is lost.
- **Dashboard:** it requests fresh database-backed data with no-store caching, filtering and pagination per provider. Polling waits five seconds after each completed request and aborts stale requests when filters change. This is not a WebSocket connection.

Monthly usage is a current-period counter, while total leads received counts historical assignments. A verified successful simulation intentionally resets the selected provider's quota/usage; a repeated callback for the same payment cannot reset again.

## Payments and notifications

The subscription endpoint only creates or reuses a pending payment. The webhook checks HMAC-SHA256 against the exact raw request bytes with a server-only shared secret and constant-time digest comparison, then validates the JSON and matches the persisted amount/currency. The transaction finalizes the pending payment, updates subscription and quota on success, and records the webhook event. Unique event IDs and the PENDING-to-terminal transition prevent repeat effects. See [payment API](payment-api.md).

The notification outbox creates one row per assignment in the allocation transaction. Delivery workers claim rows using guarded updates, a two-minute lease and an incrementing attempt counter; successful deliveries are skipped and failed or stale claims can be retried. A notification failure never deletes the lead or creates another assignment. See [recovery API](recovery-api.md).

### Design trade-offs

The shared dashboard is for a controlled demonstration, not an authenticated provider portal. Use only synthetic contacts. The payment gateway is simulated; subscriptions do not gate initial allocation and a provider's independent active flag is not modified by payments. Recovery is operator-triggered rather than scheduled. Prisma calls in the dashboard prioritize clarity over query minimization. Real database concurrency and email delivery must be verified separately.
