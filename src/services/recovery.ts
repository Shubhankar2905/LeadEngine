import { prisma } from "@/lib/prisma";
import { allocateLead } from "@/services/lead-allocation";

export async function listRecoveryItems() {
  const [pendingLeads, notifications] = await Promise.all([
    prisma.lead.findMany({
      where: { status: "PENDING_ALLOCATION" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 50,
      select: { id: true, pendingReason: true, createdAt: true, service: { select: { name: true } } },
    }),
    prisma.notification.findMany({
      where: { status: { in: ["PENDING", "FAILED"] } },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: 50,
      select: {
        id: true, status: true, retryCount: true, failureReason: true, lastAttemptAt: true,
        assignment: { select: { leadId: true, provider: { select: { name: true } } } },
      },
    }),
  ]);
  return { pendingLeads, notifications };
}

type AllocationRetryResult = {
  leadId: string;
  status: "ALLOCATED" | "PENDING_ALLOCATION" | "NOT_FOUND" | "ERROR";
  pendingReason: string | null;
  assignmentIds: string[];
};

export async function retryPendingAllocations(
  leadId?: string,
  limit = 5,
  db: Pick<typeof prisma, "lead"> = prisma,
  allocate = allocateLead,
) {
  const leads = leadId
    ? [await db.lead.findUnique({ where: { id: leadId }, select: { id: true } })]
    : await db.lead.findMany({
        where: { status: "PENDING_ALLOCATION" },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take: limit,
        select: { id: true },
      });

  const results: AllocationRetryResult[] = [];
  for (const lead of leads) {
    if (!lead) {
      results.push({ leadId: leadId!, status: "NOT_FOUND", pendingReason: "Lead not found", assignmentIds: [] });
      continue;
    }
    try {
      // Never create a new lead or bypass the existing allocator on a recovery attempt.
      const allocation = await allocate(lead.id);
      results.push({
        leadId: lead.id, status: allocation.status, pendingReason: allocation.pendingReason,
        assignmentIds: allocation.assignments.map(({ id }) => id),
      });
    } catch {
      const reason = "Allocation retry could not complete due to a temporary error";
      try {
        await db.lead.updateMany({ where: { id: lead.id, status: "PENDING_ALLOCATION" }, data: { pendingReason: reason } });
      } catch {
        // If the database is temporarily unavailable, the original lead remains retryable.
      }
      results.push({ leadId: lead.id, status: "ERROR", pendingReason: reason, assignmentIds: [] });
    }
  }
  return results;
}
