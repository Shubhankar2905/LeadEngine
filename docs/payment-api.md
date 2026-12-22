# Subscription and payment webhook simulation

No additional migration is needed: the existing `Subscription`, `Payment`, and `WebhookEvent` models support this workflow.

Set `PAYMENT_WEBHOOK_SECRET` to a strong random server-only value in `.env` and in the deployment environment. Never expose it through `NEXT_PUBLIC_*`, browser code, or a public signing endpoint. To generate a value locally, run `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and copy the output into your environment configuration privately.

## POST /api/subscribe

Send JSON `{ "providerId": "<provider ID from GET /api/providers>" }`.

The response contains `subscription`, `payment`, and `reused`. The simulation price is INR 499 (49900 paise). A new pending payment returns HTTP 201; an existing pending payment returns 200. This endpoint never activates the subscription or resets quota. A failed payment can be followed by a new subscription request.

## POST /api/webhook/payment-success

Both outcomes use this route. The callback must provide `x-webhook-signature`, a 64-character hexadecimal HMAC-SHA256 of the exact raw request body using `PAYMENT_WEBHOOK_SECRET`.

Example JSON body:

```json
{
  "eventId": "unique-gateway-event-id",
  "paymentId": "<payment.id from subscribe response>",
  "eventType": "payment.success",
  "amount": 49900,
  "currency": "INR"
}
```

Use `payment.failed` for failed payments. Sign the exact string that will be sent with `createHmac("sha256", secret).update(rawBody).digest("hex")` in trusted server-side code only. The amount and currency must match the pending payment. Invalid signatures return 401; missing configuration returns 503; invalid payload or incorrect amount returns 400; unknown payment returns 404; changed details under an existing event ID return 409.

The response includes `paymentId`, `status`, `duplicate`, and `quotaReset`. A verified successful payment activates the subscription and resets the provider's monthly quota to 10 and used quota to 0 until the next UTC calendar-month boundary. The provider's separate `isActive` flag is unchanged. Failed payments leave existing subscriptions and quotas untouched.

The first valid final payment outcome wins. An exact replay is acknowledged without a second reset; a distinct event ID for an already-finalized payment is recorded without changing payment or quota. A failed payment cannot later activate a subscription: create a new payment instead. Payment, subscription, provider and webhook event writes occur in one serializable transaction. Assignment history is never deleted.

## Tests

Run `npx --no-install tsx --test tests/payments.test.ts`. These tests cover signature verification, input validation, payment state transitions and replay handling using simulated transaction clients. They do not verify live PostgreSQL concurrency.

The protected `/test-tools` simulation UI remains a separate feature. Do not expose the signing secret to that UI; its authorized server endpoint should generate the signature and call this webhook.
