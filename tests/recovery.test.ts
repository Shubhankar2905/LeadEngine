import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "../src/generated/prisma/client";
import { allocateLead, type LeadAllocationResult } from "../src/services/lead-allocation";
import { deliverNotification, queueAssignmentNotifications } from "../src/services/notifications";
import { recoveryAuthorization } from "../src/lib/recovery-auth";
import { sendProviderEmail } from "../src/lib/provider-email";
import { GET, POST } from "../src/app/api/recovery/route";

function notificationFixture() {
  const row = {
    id: "notification-1", status: "PENDING", retryCount: 0,
    lastAttemptAt: null as Date | null, sentAt: null as Date | null, failureReason: null as string | null,
    assignment: { provider: { name: "Provider 1", email: "provider@example.com" }, lead: { id: "lead-1", service: { name: "Service 1" } } },
  };
  const db = {
    notification: {
      findUnique: async () => ({ ...row }),
      updateMany: async ({ where, data }: { where: { retryCount: number; status?: string; OR?: unknown[] }; data: { status: string; lastAttemptAt?: Date; retryCount?: { increment: number }; sentAt?: Date; failureReason: string | null } }) => {
        if (where.retryCount !== row.retryCount || (where.status && row.status !== where.status)) return { count: 0 };
        if (where.OR && !(row.status === "FAILED" || (row.status === "PENDING" && (!row.lastAttemptAt || Date.now() - row.lastAttemptAt.getTime() >= 120_000)))) return { count: 0 };
        row.status = data.status;
        row.failureReason = data.failureReason;
        if (data.retryCount) row.retryCount += data.retryCount.increment;
        if (data.lastAttemptAt) row.lastAttemptAt = data.lastAttemptAt;
        if (data.sentAt) row.sentAt = data.sentAt;
        return { count: 1 };
      },
    },
  } as unknown as Pick<Prisma.TransactionClient, "notification">;
  return { row, db };
}

test("failed delivery is persisted and a successful retry does not resend", async () => {
  const { row, db } = notificationFixture();
  const failed = await deliverNotification(row.id, db, async () => { throw new Error("Simulated failure"); });
  assert.equal(failed.status, "FAILED");
  assert.equal(row.failureReason, "Simulated failure");
  assert.equal(row.retryCount, 1);
  const sent = await deliverNotification(row.id, db, async () => "simulate");
  assert.equal(sent.status, "SENT");
  assert.equal(row.retryCount, 2);
  assert.equal(row.failureReason, null);
  assert.ok(row.sentAt);
  const duplicate = await deliverNotification(row.id, db, async () => { assert.fail("Already sent"); });
  assert.equal(duplicate.status, "SKIPPED");
  assert.equal(row.retryCount, 2);
});

test("concurrent notification attempts allow only one sender", async () => {
  const { row, db } = notificationFixture();
  let sends = 0;
  const send = async () => { sends++; return "simulate" as const; };
  const results = await Promise.all([deliverNotification(row.id, db, send), deliverNotification(row.id, db, send)]);
  assert.equal(sends, 1);
  assert.equal(results.filter((result) => result.status === "SENT").length, 1);
  assert.equal(results.filter((result) => result.status === "SKIPPED").length, 1);
});

test("a stale notification claim can be recovered after the lease expires", async () => {
  const { row, db } = notificationFixture();
  row.lastAttemptAt = new Date(Date.now() - 180_000);
  row.retryCount = 1;
  const result = await deliverNotification(row.id, db, async () => "simulate");
  assert.equal(result.status, "SENT");
  assert.equal(row.retryCount, 2);
});

test("outbox creation requests duplicate-safe inserts", async () => {
  const ids = new Set<string>();
  const tx = { notification: { createMany: async ({ data, skipDuplicates }: { data: { assignmentId: string; status: string }[]; skipDuplicates: boolean }) => {
    assert.equal(skipDuplicates, true);
    for (const item of data) { assert.equal(item.status, "PENDING"); ids.add(item.assignmentId); }
    return { count: data.length };
  } } } as unknown as Pick<Prisma.TransactionClient, "notification">;
  await queueAssignmentNotifications(tx, [{ id: "assignment-1" }, { id: "assignment-2" }]);
  await queueAssignmentNotifications(tx, [{ id: "assignment-1" }]);
  assert.deepEqual([...ids], ["assignment-1", "assignment-2"]);
});

test("pending allocation retry creates three assignments and outbox rows just once", async () => {
  const now = Date.now();
  const providers = [1, 2, 3].map((providerNumber) => ({ id: `p${providerNumber}`, providerNumber, name: `Provider ${providerNumber}`, isActive: providerNumber !== 1, usedQuota: 0, monthlyQuota: 10, quotaPeriodStart: new Date(now - 1000), quotaPeriodEnd: new Date(now + 86400000) }));
  const assignments: { id: string; providerId: string; assignedAt: Date; provider: { id: string; name: string; providerNumber: number } }[] = [];
  const notifications = new Set<string>();
  const lead: { id: string; serviceId: string; status: string; pendingReason: string | null } = { id: "lead-1", serviceId: "s1", status: "PENDING_ALLOCATION", pendingReason: null };
  const tx = {
    lead: {
      findUnique: async () => ({ ...lead, assignments: [...assignments] }),
      update: async ({ data }: { data: Partial<typeof lead> }) => Object.assign(lead, data),
    },
    providerService: { findMany: async () => providers.map((provider, i) => ({ provider, providerId: provider.id, isMandatory: i === 0 })) },
    allocationRotation: { findUnique: async () => ({ cursor: 0 }), upsert: async () => ({}) },
    provider: { updateMany: async ({ where }: { where: { id: string } }) => { providers.find((p) => p.id === where.id)!.usedQuota++; return { count: 1 }; } },
    leadAssignment: {
      createMany: async ({ data }: { data: { providerId: string }[] }) => {
        for (const item of data) {
          assert.ok(!assignments.some((a) => a.providerId === item.providerId));
          const provider = providers.find((p) => p.id === item.providerId)!;
          assignments.push({ id: `a-${provider.id}`, providerId: provider.id, assignedAt: new Date(), provider });
        }
        return { count: data.length };
      },
      findMany: async () => assignments,
    },
    notification: { createMany: async ({ data, skipDuplicates }: { data: { assignmentId: string }[]; skipDuplicates: boolean }) => {
      assert.equal(skipDuplicates, true);
      for (const item of data) notifications.add(item.assignmentId);
      return { count: data.length };
    } },
  } as unknown as Prisma.TransactionClient;
  const run = (operation: (client: Prisma.TransactionClient) => Promise<LeadAllocationResult>) => operation(tx);
  assert.equal((await allocateLead(lead.id, run)).status, "PENDING_ALLOCATION");
  assert.equal(assignments.length, 0);
  providers[0].isActive = true;
  assert.equal((await allocateLead(lead.id, run)).status, "ALLOCATED");
  assert.equal((await allocateLead(lead.id, run)).status, "ALLOCATED");
  assert.equal(assignments.length, 3);
  assert.equal(notifications.size, 3);
  assert.deepEqual(providers.map((provider) => provider.usedQuota), [1, 1, 1]);
});

test("email simulation succeeds or fails without external calls", async () => {
  const original = process.env.NOTIFICATION_EMAIL_MODE;
  const email = { notificationId: "n1", to: "provider@example.com", providerName: "Provider 1", serviceName: "Service 1", leadId: "l1" };
  try {
    process.env.NOTIFICATION_EMAIL_MODE = "simulate";
    assert.equal(await sendProviderEmail(email), "simulate");
    process.env.NOTIFICATION_EMAIL_MODE = "fail";
    await assert.rejects(sendProviderEmail(email), /Simulated email delivery failure/);
  } finally {
    if (original === undefined) delete process.env.NOTIFICATION_EMAIL_MODE;
    else process.env.NOTIFICATION_EMAIL_MODE = original;
  }
});

test("recovery API fails closed and rejects unauthorized requests before database access", async () => {
  const previous = process.env.RECOVERY_ADMIN_TOKEN;
  const url = "http://localhost/api/recovery";
  try {
    delete process.env.RECOVERY_ADMIN_TOKEN;
    assert.equal((await GET(new Request(url))).status, 503);
    process.env.RECOVERY_ADMIN_TOKEN = "test-admin-token";
    assert.equal((await GET(new Request(url))).status, 401);
    assert.equal((await POST(new Request(url, { method: "POST", body: "{}" }))).status, 401);
    const authorized = new Request(url, { method: "POST", headers: { Authorization: "Bearer test-admin-token" }, body: "{}" });
    assert.equal(recoveryAuthorization(authorized), 200);
    assert.equal((await POST(authorized)).status, 400);
  } finally {
    if (previous === undefined) delete process.env.RECOVERY_ADMIN_TOKEN;
    else process.env.RECOVERY_ADMIN_TOKEN = previous;
  }
});
