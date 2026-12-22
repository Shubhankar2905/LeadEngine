import { createHmac, randomInt, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { listRecoveryItems } from "@/services/recovery";
import { POST as submitLead } from "@/app/api/leads/route";
import { POST as subscribe } from "@/app/api/subscribe/route";
import { POST as webhook } from "@/app/api/webhook/payment-success/route";
import type { PaymentWebhook } from "@/schemas/payments";

export type TestPaymentScenario = "success" | "failure" | "duplicate" | "invalid-signature";

export async function getTestToolsState() {
  const [services, providers, recovery] = await Promise.all([
    prisma.service.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.provider.findMany({
      orderBy: { providerNumber: "asc" },
      select: {
        id: true, name: true, providerNumber: true, isActive: true,
        monthlyQuota: true, usedQuota: true, quotaPeriodEnd: true,
        subscription: { select: { status: true, expiresAt: true } },
      },
    }),
    listRecoveryItems(),
  ]);
  const now = new Date();
  return {
    services,
    providers: providers.map(({ quotaPeriodEnd, usedQuota: storedUsage, subscription, ...provider }) => {
      const usedQuota = quotaPeriodEnd <= now ? 0 : storedUsage;
      return {
        ...provider, usedQuota, remainingQuota: Math.max(0, provider.monthlyQuota - usedQuota),
        subscriptionStatus: subscription?.status === "ACTIVE" && subscription.expiresAt && subscription.expiresAt <= now
          ? "EXPIRED" : subscription?.status ?? "INACTIVE",
      };
    }),
    ...recovery,
    emailMode: process.env.NOTIFICATION_EMAIL_MODE ?? "resend",
    refreshedAt: now.toISOString(),
  };
}

// Use synthetic enquiry data and the same request handler as real customers.
// The database's unique constraint remains authoritative if a generated number collides.
export async function generateTestLeads(serviceId: string, count: 1 | 10 | 20, submit: (request: NextRequest) => Promise<Response> = submitLead) {
  const started = Date.now();
  const runId = randomUUID().slice(0, 8);
  const numbers = new Set<string>();
  const payloads = Array.from({ length: count }, (_, index) => {
    let mobileNumber: string;
    do { mobileNumber = `699${randomInt(0, 10_000_000).toString().padStart(7, "0")}`; }
    while (numbers.has(mobileNumber));
    numbers.add(mobileNumber);
    return {
      customerName: `TEST ${runId}-${index + 1}`,
      mobileNumber, city: "Test City", serviceId,
      description: `Synthetic LeadEngine test enquiry ${runId}-${index + 1}. Do not contact.`,
    };
  });

  // Start every submission before awaiting the results to exercise concurrent allocation.
  const results = await Promise.all(payloads.map(async (payload, index) => {
    try {
      const response = await submit(new NextRequest("http://localhost/api/leads", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      }));
      const body = await response.json() as {
        lead?: { id: string }; allocation?: { status: string; assignedProviders: { name: string }[]; pendingReason: string | null }; error?: string;
      };
      return {
        index: index + 1, name: payload.customerName, httpStatus: response.status,
        leadId: body.lead?.id ?? null,
        status: response.ok ? body.allocation?.status ?? "ERROR" : "ERROR",
        providers: body.allocation?.assignedProviders.map(({ name }) => name) ?? [],
        reason: body.allocation?.pendingReason ?? body.error ?? null,
      };
    } catch {
      return { index: index + 1, name: payload.customerName, httpStatus: 500, leadId: null, status: "ERROR", providers: [], reason: "Submission did not complete" };
    }
  }));
  const allocated = results.filter((result) => result.status === "ALLOCATED").length;
  const pending = results.filter((result) => result.status === "PENDING_ALLOCATION").length;
  return { runId, count, allocated, pending, failed: count - allocated - pending, elapsedMs: Date.now() - started, results };
}

export async function simulatePayment(
  providerId: string,
  scenario: TestPaymentScenario,
  subscribeHandler: (request: Request) => Promise<Response> = subscribe,
  webhookHandler: (request: Request) => Promise<Response> = webhook,
  findPayment: (id: string) => Promise<{ status: string } | null> = async (id) => prisma.payment.findUnique({ where: { id }, select: { status: true } }),
  secret = process.env.PAYMENT_WEBHOOK_SECRET,
) {
  if (!secret) throw new Error("Payment webhook is not configured");
  const subscriptionResponse = await subscribeHandler(new Request("http://localhost/api/subscribe", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ providerId }),
  }));
  const subscription = await subscriptionResponse.json() as { payment?: { id: string; amount: number; currency: "INR" }; error?: string };
  if (!subscriptionResponse.ok || !subscription.payment) {
    return { scenario, passed: false, paymentId: null, paymentStatus: null, subscriptionHttpStatus: subscriptionResponse.status, error: subscription.error ?? "Could not create payment", attempts: [] };
  }
  const payment = subscription.payment;
  const event: PaymentWebhook = {
    eventId: randomUUID(), paymentId: payment.id,
    eventType: scenario === "failure" ? "payment.failed" : "payment.success",
    amount: payment.amount, currency: payment.currency,
  };
  async function sendEvent(payload: PaymentWebhook, label: string, invalid = false) {
    const body = JSON.stringify(payload);
    // The secret and signed headers never leave the server or appear in the response.
    const correctSignature = createHmac("sha256", secret!).update(body).digest("hex");
    const signature = invalid ? (correctSignature[0] === "0" ? "1" : "0") + correctSignature.slice(1) : correctSignature;
    const response = await webhookHandler(new Request("http://localhost/api/webhook/payment-success", {
      method: "POST", headers: { "Content-Type": "application/json", "x-webhook-signature": signature }, body,
    }));
    return { label, eventId: payload.eventId, httpStatus: response.status, result: await response.json() as { status?: string; duplicate?: boolean; quotaReset?: boolean; error?: string } };
  }

  const first = await sendEvent(event, "Initial webhook", scenario === "invalid-signature");
  const attempts = [first];
  if (scenario === "duplicate") {
    attempts.push(await sendEvent(event, "Exact replay"));
    attempts.push(await sendEvent({ ...event, eventId: randomUUID() }, "New event for same payment"));
  }
  const saved = await findPayment(payment.id);
  const paymentStatus = saved?.status ?? null;
  let passed: boolean;
  if (scenario === "invalid-signature") passed = first.httpStatus === 401 && paymentStatus === "PENDING";
  else if (scenario === "failure") passed = first.httpStatus === 200 && paymentStatus === "FAILED" && first.result.quotaReset === false;
  else passed = first.httpStatus === 200 && paymentStatus === "SUCCESS" && first.result.quotaReset === true &&
      attempts.slice(1).every((attempt) => attempt.httpStatus === 200 && attempt.result.duplicate === true && attempt.result.quotaReset === false);
  return { scenario, passed, paymentId: payment.id, paymentStatus, subscriptionHttpStatus: subscriptionResponse.status, attempts };
}
