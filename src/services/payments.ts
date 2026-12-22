import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { PaymentWebhook } from "@/schemas/payments";

const MONTHLY_QUOTA = 10;
// Simulation price in paise (INR 499), not supplied by the client.
const SUBSCRIPTION_AMOUNT = 49900;

export class PaymentError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

class PaymentConflict extends Error {}

// Serializable transactions coordinate concurrent webhooks, subscriptions and lead allocation.
async function transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 10000,
      });
    } catch (error) {
      const retryable = error instanceof PaymentConflict ||
        (error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === "P2034" || error.code === "P2002"));
      if (!retryable || attempt >= 3) throw error;
    }
  }
}

export async function requestSubscription(providerId: string, runTransaction = transaction) {
  return runTransaction(async (tx) => {
    const provider = await tx.provider.findUnique({ where: { id: providerId }, select: { id: true } });
    if (!provider) throw new PaymentError("Provider not found", 404);

    // Do not deactivate an existing subscription when requesting a renewal.
    const subscription = await tx.subscription.upsert({
      where: { providerId },
      create: { providerId, status: "INACTIVE" },
      update: {},
    });

    const pending = await tx.payment.findFirst({
      where: { subscriptionId: subscription.id, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    });
    if (pending) return { subscription, payment: pending, reused: true };

    const payment = await tx.payment.create({
      data: { subscriptionId: subscription.id, amount: SUBSCRIPTION_AMOUNT, currency: "INR", status: "PENDING" },
    });
    return { subscription, payment, reused: false };
  });
}

export async function processPaymentWebhook(event: PaymentWebhook, runTransaction = transaction) {
  return runTransaction(async (tx) => {
    const existing = await tx.webhookEvent.findUnique({ where: { eventId: event.eventId } });
    if (existing) {
      const saved = existing.payload as PaymentWebhook;
      if (existing.paymentId !== event.paymentId || existing.eventType !== event.eventType ||
          saved.amount !== event.amount || saved.currency !== event.currency) {
        throw new PaymentError("Event ID has already been used with different details", 409);
      }
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: event.paymentId } });
      return { paymentId: payment.id, status: payment.status, duplicate: true, quotaReset: false };
    }

    const payment = await tx.payment.findUnique({
      where: { id: event.paymentId },
      include: { subscription: true },
    });
    if (!payment) throw new PaymentError("Payment not found", 404);
    if (payment.amount !== event.amount || payment.currency !== event.currency) {
      throw new PaymentError("Payment amount or currency does not match", 400);
    }

    const now = new Date();
    // Even a new event ID cannot settle an already finalized payment twice.
    // Keep its event history, but do not change the payment or quota again.
    if (payment.status !== "PENDING") {
      await tx.webhookEvent.create({ data: {
        eventId: event.eventId, paymentId: payment.id, eventType: event.eventType,
        payload: event, processedAt: now,
      } });
      return { paymentId: payment.id, status: payment.status, duplicate: true, quotaReset: false };
    }

    const status = event.eventType === "payment.success" ? "SUCCESS" : "FAILED";
    const updated = await tx.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: { status },
    });
    if (updated.count !== 1) throw new PaymentConflict();

    if (status === "SUCCESS") {
      // Use the same UTC calendar-month boundary as the allocation engine.
      const expiresAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
      await tx.subscription.update({
        where: { id: payment.subscriptionId },
        data: { status: "ACTIVE", startsAt: now, expiresAt },
      });
      await tx.provider.update({
        where: { id: payment.subscription.providerId },
        data: { monthlyQuota: MONTHLY_QUOTA, usedQuota: 0, quotaPeriodStart: now, quotaPeriodEnd: expiresAt },
      });
    }

    await tx.webhookEvent.create({ data: {
      eventId: event.eventId, paymentId: payment.id, eventType: event.eventType,
      payload: event, processedAt: now,
    } });

    return { paymentId: payment.id, status, duplicate: false, quotaReset: status === "SUCCESS" };
  });
}
