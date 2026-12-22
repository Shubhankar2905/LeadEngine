# API reference

Base URL: `http://localhost:3000` locally, or the deployed origin. Requests with bodies use `Content-Type: application/json`. Identifiers shown in angle brackets must be replaced with actual IDs returned by the API. Error responses contain an `error` string and, where applicable, validation details.

## GET /api/services

Returns an array of available services, sorted by name.

```json
[{ "id": "<serviceId>", "name": "Service 1" }]
```

## POST /api/leads

Creates a lead then attempts allocation.

```json
{
  "customerName": "Demo Customer",
  "mobileNumber": "6990000001",
  "city": "Test City",
  "serviceId": "<serviceId>",
  "description": "Synthetic request for the demo."
}
```

Name/city require 2–100 characters, mobile must be ten digits beginning with 6–9, and description must be 10–1000 characters. The service must exist. The mobile/service pair must be unique.

HTTP 201 response structure (illustrative values):

```json
{
  "message": "Enquiry submitted successfully",
  "lead": { "id": "<leadId>", "status": "ALLOCATED", "pendingReason": null },
  "allocation": {
    "status": "ALLOCATED",
    "assignedProviders": [
      { "id": "<providerId>", "name": "Provider 1", "providerNumber": 1 },
      { "id": "<providerId>", "name": "Provider 2", "providerNumber": 2 },
      { "id": "<providerId>", "name": "Provider 3", "providerNumber": 3 }
    ],
    "pendingReason": null
  }
}
```

The actual `lead` object also includes submitted details and timestamps. If capacity is insufficient, HTTP 201 still signifies a saved enquiry: allocation status is `PENDING_ALLOCATION`, assigned providers is empty, and a reason is supplied. Invalid input returns 400, unknown service 404, duplicate mobile/service 409.

## GET /api/providers

Returns `{ providers, services, refreshedAt }`, including all providers regardless of filters. Each provider includes identifier, name, number, active flag, offered services, monthly and used quota, remaining quota, total leads received, paginated lead rows and pagination metadata. Mobile numbers are masked in the response. Search and service filters apply to assigned enquiry lists.

| Query parameter | Meaning |
| --- | --- |
| `search` | Case-insensitive customer name/city or mobile substring; max 100 characters |
| `serviceId` | Filter assigned enquiries by service ID |
| `pageSize` | Rows per provider (1–50, default 5) |
| `page.<providerId>` | Page number for an individual provider (1–10000, defaults to 1) |

Example: `/api/providers?search=Demo&pageSize=5&page.%3CproviderId%3E=2` (replace the encoded placeholder with the real ID). Invalid or unknown query parameters return 400. Pagination is clamped to the available matching pages.

## POST /api/subscribe

`{ "providerId": "<providerId>" }` creates a pending INR 499 simulated payment (amount 49900 paise) or returns an existing pending one. Returns `{ subscription, payment, reused }` with HTTP 201 for new or 200 for reused. Unknown provider returns 404. It does not activate a subscription or reset quota.

## POST /api/webhook/payment-success

Accepts success and failure callbacks. Header `x-webhook-signature` must be the hexadecimal HMAC-SHA256 of the exact raw JSON body using the server's `PAYMENT_WEBHOOK_SECRET`.

```json
{
  "eventId": "<gatewayEventId>",
  "paymentId": "<paymentId>",
  "eventType": "payment.success",
  "amount": 49900,
  "currency": "INR"
}
```

Use `payment.failed` to simulate failure. Response includes `paymentId`, `status`, `duplicate` and `quotaReset`. Valid replays return HTTP 200 without resetting quota again. Invalid signature returns 401; invalid payload or amount 400; unknown payment 404; conflicting reuse of an event ID 409; missing secret 503. See [payment security and examples](payment-api.md).

## GET /api/recovery (protected)

Header: `Authorization: Bearer <RECOVERY_ADMIN_TOKEN>`. Lists up to 50 pending allocations and 50 pending/failed notification records with reasons, attempts and reference IDs.

## POST /api/recovery (protected)

Same bearer header. Examples:

```json
{ "action": "retry-allocations", "leadId": "<leadId>" }
```

```json
{ "action": "retry-notifications", "notificationId": "<notificationId>" }
```

Omit the ID for a batch retry; optional `limit` is 1–5, default 5. Returns `{ results }` with individual statuses and reasons. Unknown individual record returns 404; unauthorized access 401; missing configured token 503. See [recovery details](recovery-api.md).

## GET /api/test-tools (protected)

Same bearer header. Returns services, provider quota and subscription status, pending leads and notifications, email mode and refresh timestamp.

## POST /api/test-tools (protected)

Same bearer header. Generate enquiries:

```json
{ "action": "generate-leads", "serviceId": "<serviceId>", "count": 20 }
```

Allowed counts: 1, 10, 20. Returns run ID, allocated/pending/failed counts, elapsed time and per-enquiry outcomes.

Simulate a payment:

```json
{ "action": "simulate-payment", "providerId": "<providerId>", "scenario": "duplicate" }
```

Allowed scenarios: `success`, `failure`, `duplicate`, `invalid-signature`. Returns the test pass/fail flag, stored payment status and callback outcomes. Signing happens on the server. The invalid-signature simulation is expected to reject the nested webhook with 401; the testing endpoint itself can return 200 with `passed: true` because rejection was the expected result. See [test tools](test-tools.md).

## Security boundary

Public enquiry and common dashboard routes support the assignment demo; they are not intended for confidential real customer records. Recovery and testing routes require a different secret from the webhook signature secret. No client code receives the signing secret. Keep both tokens and connection strings private, use HTTPS on deployment, and share only the recovery token privately with the evaluator.
