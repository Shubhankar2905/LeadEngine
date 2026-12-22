import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { sendProviderEmail, type EmailDeliveryMode } from "@/lib/provider-email";

const CLAIM_LEASE_MS = 120_000;

// The unique assignmentId makes this safe both for new allocations and replays.
export async function queueAssignmentNotifications(
  tx: Pick<Prisma.TransactionClient, "notification">,
  assignments: { id: string }[]
) {
  if (assignments.length === 0) return;
  await tx.notification.createMany({
    data: assignments.map(({ id }) => ({ assignmentId: id, status: "PENDING" })),
    skipDuplicates: true,
  });
}

export function retryableNotifications(now = new Date()): Prisma.NotificationWhereInput {
  return {
    OR: [
      { status: "FAILED" },
      { status: "PENDING", OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lte: new Date(now.getTime() - CLAIM_LEASE_MS) } }] },
    ],
  };
}

type DeliveryResult = {
  notificationId: string;
  status: "SENT" | "FAILED" | "SKIPPED" | "NOT_FOUND" | "ERROR";
  reason?: string;
  mode?: EmailDeliveryMode;
};

export async function deliverNotification(
  notificationId: string,
  db: Pick<typeof prisma, "notification"> = prisma,
  send = sendProviderEmail,
): Promise<DeliveryResult> {
  const notification = await db.notification.findUnique({
    where: { id: notificationId },
    include: {
      assignment: {
        select: {
          provider: { select: { name: true, email: true } },
          lead: { select: { id: true, service: { select: { name: true } } } },
        },
      },
    },
  });
  if (!notification) return { notificationId, status: "NOT_FOUND" };

  const now = new Date();
  // Claim the attempt atomically. retryCount fences completion writes from stale workers.
  const claimed = await db.notification.updateMany({
    where: { id: notificationId, retryCount: notification.retryCount, ...retryableNotifications(now) },
    data: { status: "PENDING", lastAttemptAt: now, retryCount: { increment: 1 }, failureReason: null },
  });
  if (claimed.count !== 1) return { notificationId, status: "SKIPPED", reason: "Already sent or another worker is processing it" };

  const attempt = notification.retryCount + 1;
  const completionWhere = { id: notificationId, retryCount: attempt, status: "PENDING" as const };
  let mode: EmailDeliveryMode;
  try {
    mode = await send({
      notificationId,
      to: notification.assignment.provider.email,
      providerName: notification.assignment.provider.name,
      serviceName: notification.assignment.lead.service.name,
      leadId: notification.assignment.lead.id,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 250) : "Email delivery failed";
    const updated = await db.notification.updateMany({
      where: completionWhere,
      data: { status: "FAILED", failureReason: reason },
    });
    return updated.count === 1
      ? { notificationId, status: "FAILED", reason }
      : { notificationId, status: "SKIPPED", reason: "Attempt was superseded" };
  }

  // A database error here leaves a recoverable PENDING claim instead of losing the lead.
  const updated = await db.notification.updateMany({
    where: completionWhere,
    data: { status: "SENT", sentAt: new Date(), failureReason: null },
  });
  return updated.count === 1
    ? { notificationId, status: "SENT", mode }
    : { notificationId, status: "SKIPPED", reason: "Attempt was superseded" };
}

async function deliverBatch(ids: string[]): Promise<DeliveryResult[]> {
  return Promise.all(ids.map(async (notificationId) => {
    try {
      return await deliverNotification(notificationId);
    } catch {
      return { notificationId, status: "ERROR", reason: "Notification processing could not finish; retry later" };
    }
  }));
}

export async function dispatchAssignmentNotifications(assignmentIds: string[]) {
  if (assignmentIds.length === 0) return [];
  const notifications = await prisma.notification.findMany({
    where: { assignmentId: { in: assignmentIds }, ...retryableNotifications() },
    select: { id: true },
  });
  return deliverBatch(notifications.map(({ id }) => id));
}

export async function retryNotifications(notificationId?: string, limit = 5) {
  if (notificationId) return deliverBatch([notificationId]);
  const notifications = await prisma.notification.findMany({
    where: retryableNotifications(),
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: limit,
    select: { id: true },
  });
  return deliverBatch(notifications.map(({ id }) => id));
}
