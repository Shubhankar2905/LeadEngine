import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import type { Prisma } from "../src/generated/prisma/client";
import { verifyWebhookSignature } from "../src/lib/webhook-signature";
import { paymentWebhookSchema } from "../src/schemas/payments";
import { PaymentError, processPaymentWebhook, requestSubscription } from "../src/services/payments";
import type { PaymentWebhook } from "../src/schemas/payments";
import { POST as webhookPost } from "../src/app/api/webhook/payment-success/route";

const event: PaymentWebhook = {
  eventId: "event-1", paymentId: "payment-1", eventType: "payment.success", amount: 49900, currency: "INR",
};

function fixture() {
  const subscription = { id: "subscription-1", providerId: "provider-1", status: "INACTIVE" };
  const provider = { id: "provider-1", monthlyQuota: 10, usedQuota: 7, isActive: true };
  const payment = { id: "payment-1", subscriptionId: subscription.id, status: "PENDING", amount: 49900, currency: "INR", subscription };
  const events = new Map<string, { eventId: string; paymentId: string; eventType: string; payload: PaymentWebhook; processedAt: Date }>();
  let quotaResets = 0;
  let paymentCreates = 0;
  let pendingPaymentExists = false;

  const tx = {
    provider: {
      findUnique: async () => provider,
      update: async ({ data }: { data: Partial<typeof provider> }) => { quotaResets++; Object.assign(provider, data); return provider; },
    },
    subscription: {
      upsert: async () => subscription,
      update: async ({ data }: { data: Partial<typeof subscription> }) => { Object.assign(subscription, data); return subscription; },
    },
    payment: {
      findFirst: async () => pendingPaymentExists && payment.status === "PENDING" ? payment : null,
      create: async () => { paymentCreates++; pendingPaymentExists = true; return payment; },
      findUnique: async () => payment,
      findUniqueOrThrow: async () => payment,
      updateMany: async ({ data }: { data: { status: string } }) => {
        if (payment.status !== "PENDING") return { count: 0 };
        payment.status = data.status; return { count: 1 };
      },
    },
    webhookEvent: {
      findUnique: async ({ where }: { where: { eventId: string } }) => events.get(where.eventId) ?? null,
      create: async ({ data }: { data: { eventId: string; paymentId: string; eventType: string; payload: PaymentWebhook; processedAt: Date } }) => { events.set(data.eventId, data); return data; },
    },
  };
  const run = <T>(operation: (client: Prisma.TransactionClient) => Promise<T>) => operation(tx as unknown as Prisma.TransactionClient);
  return { run, provider, payment, subscription, events, quotaResets: () => quotaResets, paymentCreates: () => paymentCreates };
}

test("signature verifies the raw body and rejects tampering or malformed signatures", () => {
  const body = JSON.stringify(event);
  const secret = "test-secret";
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(verifyWebhookSignature(Buffer.from(body), signature, secret), true);
  assert.equal(verifyWebhookSignature(body + " ", signature, secret), false);
  assert.equal(verifyWebhookSignature(body, signature, "wrong-secret"), false);
  assert.equal(verifyWebhookSignature(body, "invalid", secret), false);
  assert.equal(verifyWebhookSignature(body, null, secret), false);
});

test("webhook schema rejects invalid status and currency", () => {
  assert.equal(paymentWebhookSchema.safeParse(event).success, true);
  assert.equal(paymentWebhookSchema.safeParse({ ...event, eventType: "unknown" }).success, false);
  assert.equal(paymentWebhookSchema.safeParse({ ...event, currency: "USD" }).success, false);
});

test("webhook route rejects unsigned requests and signed invalid JSON before database access", async () => {
  const previous = process.env.PAYMENT_WEBHOOK_SECRET;
  const secret = "test-only-secret";
  process.env.PAYMENT_WEBHOOK_SECRET = secret;
  try {
    const url = "http://localhost/api/webhook/payment-success";
    const unsigned = await webhookPost(new Request(url, { method: "POST", body: JSON.stringify(event) }));
    assert.equal(unsigned.status, 401);
    const body = "not-json";
    const signature = createHmac("sha256", secret).update(body).digest("hex");
    const invalid = await webhookPost(new Request(url, { method: "POST", body, headers: { "x-webhook-signature": signature } }));
    assert.equal(invalid.status, 400);
  } finally {
    if (previous === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = previous;
  }
});

test("subscription creates a pending payment without activating or resetting quota", async () => {
  const f = fixture();
  const first = await requestSubscription(f.provider.id, f.run);
  const second = await requestSubscription(f.provider.id, f.run);
  assert.equal(first.payment.status, "PENDING");
  assert.equal(first.reused, false);
  assert.equal(second.reused, true);
  assert.equal(f.paymentCreates(), 1);
  assert.equal(f.subscription.status, "INACTIVE");
  assert.equal(f.provider.usedQuota, 7);
});

test("successful webhook activates and resets exactly once, including different event IDs", async () => {
  const f = fixture();
  const first = await processPaymentWebhook(event, f.run);
  assert.equal(first.status, "SUCCESS");
  assert.equal(first.quotaReset, true);
  assert.equal(f.subscription.status, "ACTIVE");
  assert.equal(f.provider.usedQuota, 0);
  assert.equal(f.provider.monthlyQuota, 10);
  f.provider.usedQuota = 3;
  const duplicate = await processPaymentWebhook(event, f.run);
  const newEvent = await processPaymentWebhook({ ...event, eventId: "event-2" }, f.run);
  assert.equal(duplicate.duplicate, true);
  assert.equal(newEvent.duplicate, true);
  assert.equal(f.provider.usedQuota, 3);
  assert.equal(f.quotaResets(), 1);
  assert.equal(f.events.size, 2);
});

test("failed payment is recorded without affecting quota or an existing subscription", async () => {
  const f = fixture();
  f.subscription.status = "ACTIVE";
  const result = await processPaymentWebhook({ ...event, eventType: "payment.failed" }, f.run);
  assert.equal(result.status, "FAILED");
  assert.equal(result.quotaReset, false);
  assert.equal(f.provider.usedQuota, 7);
  assert.equal(f.subscription.status, "ACTIVE");
  assert.equal(f.events.size, 1);
  const laterSuccess = await processPaymentWebhook({ ...event, eventId: "event-2" }, f.run);
  assert.equal(laterSuccess.status, "FAILED");
  assert.equal(f.quotaResets(), 0);
});

test("amount mismatch and reused event ID with changed payload are rejected", async () => {
  const f = fixture();
  await assert.rejects(processPaymentWebhook({ ...event, amount: 1 }, f.run), (e: unknown) => e instanceof PaymentError && e.status === 400);
  assert.equal(f.events.size, 0);
  await processPaymentWebhook(event, f.run);
  await assert.rejects(processPaymentWebhook({ ...event, eventType: "payment.failed" }, f.run), (e: unknown) => e instanceof PaymentError && e.status === 409);
  assert.equal(f.quotaResets(), 1);
});
