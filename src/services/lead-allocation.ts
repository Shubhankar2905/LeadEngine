import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { queueAssignmentNotifications } from "@/services/notifications";

const REQUIRED_PROVIDER_COUNT = 3;
const MAX_TRANSACTION_ATTEMPTS = 3;

const assignmentSelect = {
  id: true,
  providerId: true,
  assignedAt: true,
  provider: {
    select: {
      id: true,
      name: true,
      providerNumber: true,
    },
  },
} as const;

type AllocationAssignment = {
  id: string;
  providerId: string;
  assignedAt: Date;
  provider: {
    id: string;
    name: string;
    providerNumber: number;
  };
};

export type LeadAllocationResult =
  | {
      status: "ALLOCATED";
      assignments: AllocationAssignment[];
      pendingReason: null;
    }
  | {
      status: "PENDING_ALLOCATION";
      assignments: [];
      pendingReason: string;
    };

class AllocationConflictError extends Error {}

function nextUtcMonth(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
}

function pendingResult(pendingReason: string): LeadAllocationResult {
  return {
    status: "PENDING_ALLOCATION",
    assignments: [],
    pendingReason,
  };
}

function isRetryableConflict(error: unknown) {
  return (
    error instanceof AllocationConflictError ||
    (error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2034" || error.code === "P2002"))
  );
}

function allocationTransaction(operation: (tx: Prisma.TransactionClient) => Promise<LeadAllocationResult>) {
  return prisma.$transaction(operation, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function allocateLead(
  leadId: string,
  runTransaction = allocationTransaction,
): Promise<LeadAllocationResult> {
  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await runTransaction(
        async (tx) => {
          const lead = await tx.lead.findUnique({
            where: { id: leadId },
            include: {
              assignments: {
                select: assignmentSelect,
              },
            },
          });

          if (!lead) {
            throw new Error(`Lead ${leadId} was not found`);
          }

          if (lead.status === "ALLOCATED") {
            // Backfill missing outbox records when an older allocation is explicitly retried.
            await queueAssignmentNotifications(tx, lead.assignments);
            return {
              status: "ALLOCATED",
              assignments: lead.assignments,
              pendingReason: null,
            };
          }

          if (lead.assignments.length > 0) {
            const reason =
              "Existing assignments need review before this lead can be reallocated.";
            await tx.lead.update({
              where: { id: leadId },
              data: { status: "PENDING_ALLOCATION", pendingReason: reason },
            });
            return pendingResult(reason);
          }

          const [mappings, rotation] = await Promise.all([
            tx.providerService.findMany({
              where: { serviceId: lead.serviceId },
              include: { provider: true },
            }),
            tx.allocationRotation.findUnique({
              where: { serviceId: lead.serviceId },
            }),
          ]);

          if (mappings.length === 0) {
            const reason = "No providers are configured for this service.";
            await tx.lead.update({
              where: { id: leadId },
              data: { status: "PENDING_ALLOCATION", pendingReason: reason },
            });
            return pendingResult(reason);
          }

          const now = new Date();
          const currentProviders = new Map<
            string,
            (typeof mappings)[number]["provider"]
          >();

          for (const mapping of mappings) {
            let provider = mapping.provider;

            if (provider.quotaPeriodEnd <= now) {
              let periodStart = provider.quotaPeriodEnd;
              let periodEnd = nextUtcMonth(periodStart);

              while (periodEnd <= now) {
                periodStart = periodEnd;
                periodEnd = nextUtcMonth(periodEnd);
              }

              // Quota rollover only resets the current period; assignment history remains intact.
              provider = await tx.provider.update({
                where: { id: provider.id },
                data: {
                  usedQuota: 0,
                  quotaPeriodStart: periodStart,
                  quotaPeriodEnd: periodEnd,
                },
              });
            }

            currentProviders.set(provider.id, provider);
          }

          const mandatoryProviders = mappings
            .filter((mapping) => mapping.isMandatory)
            .map((mapping) => {
              const provider = currentProviders.get(mapping.providerId);
              if (!provider) {
                throw new Error(
                  `Mapped provider ${mapping.providerId} was not loaded`
                );
              }
              return provider;
            })
            .sort((a, b) => a.providerNumber - b.providerNumber);
          const optionalProviders = mappings
            .filter((mapping) => !mapping.isMandatory)
            .map((mapping) => {
              const provider = currentProviders.get(mapping.providerId);
              if (!provider) {
                throw new Error(
                  `Mapped provider ${mapping.providerId} was not loaded`
                );
              }
              return provider;
            })
            .sort((a, b) => a.providerNumber - b.providerNumber);

          if (mandatoryProviders.length > REQUIRED_PROVIDER_COUNT) {
            const reason =
              "Service configuration has more mandatory providers than the three-provider allocation limit.";
            await tx.lead.update({
              where: { id: leadId },
              data: { status: "PENDING_ALLOCATION", pendingReason: reason },
            });
            return pendingResult(reason);
          }

          const unavailableMandatory = mandatoryProviders.filter(
            (provider) => !provider.isActive || provider.usedQuota >= provider.monthlyQuota
          );
          if (unavailableMandatory.length > 0) {
            const details = unavailableMandatory.map((provider) => {
              const issue = !provider.isActive
                ? "inactive"
                : "monthly quota exhausted";
              return `${provider.name} (${issue})`;
            });
            const reason = `Mandatory provider unavailable: ${details.join(", ")}.`;
            await tx.lead.update({
              where: { id: leadId },
              data: { status: "PENDING_ALLOCATION", pendingReason: reason },
            });
            return pendingResult(reason);
          }

          const optionalCount =
            REQUIRED_PROVIDER_COUNT - mandatoryProviders.length;
          if (optionalProviders.length < optionalCount) {
            const reason = `Service has only ${mappings.length} mapped providers; exactly ${REQUIRED_PROVIDER_COUNT} are required.`;
            await tx.lead.update({
              where: { id: leadId },
              data: { status: "PENDING_ALLOCATION", pendingReason: reason },
            });
            return pendingResult(reason);
          }

          const eligibleOptional = optionalProviders.filter(
            (provider) =>
              provider.isActive && provider.usedQuota < provider.monthlyQuota
          );
          const startIndex =
            optionalProviders.length === 0
              ? 0
              : ((rotation?.cursor ?? 0) % optionalProviders.length +
                  optionalProviders.length) %
                optionalProviders.length;

          // Walk the ordered pool once from the cursor, skipping providers that cannot take a lead.
          const selectedOptional = [];
          for (
            let offset = 0;
            offset < optionalProviders.length &&
            selectedOptional.length < optionalCount;
            offset += 1
          ) {
            const provider =
              optionalProviders[
                (startIndex + offset) % optionalProviders.length
              ];
            if (
              provider.isActive &&
              provider.usedQuota < provider.monthlyQuota
            ) {
              selectedOptional.push(provider);
            }
          }

          if (selectedOptional.length < optionalCount) {
            const reason = `Only ${eligibleOptional.length} of ${optionalCount} required optional providers are active and within quota.`;
            await tx.lead.update({
              where: { id: leadId },
              data: { status: "PENDING_ALLOCATION", pendingReason: reason },
            });
            return pendingResult(reason);
          }

          const selectedProviders = [
            ...mandatoryProviders,
            ...selectedOptional,
          ];
          if (
            new Set(selectedProviders.map((provider) => provider.id)).size !==
            REQUIRED_PROVIDER_COUNT
          ) {
            const reason =
              "Service configuration does not contain three distinct providers.";
            await tx.lead.update({
              where: { id: leadId },
              data: { status: "PENDING_ALLOCATION", pendingReason: reason },
            });
            return pendingResult(reason);
          }

          // Serializable isolation and guarded increments prevent concurrent allocations from overspending quota.
          for (const provider of selectedProviders) {
            const result = await tx.provider.updateMany({
              where: {
                id: provider.id,
                isActive: true,
                monthlyQuota: provider.monthlyQuota,
                usedQuota: { lt: provider.monthlyQuota },
                quotaPeriodStart: provider.quotaPeriodStart,
                quotaPeriodEnd: { gt: now },
              },
              data: { usedQuota: { increment: 1 } },
            });

            if (result.count !== 1) {
              throw new AllocationConflictError(
                `Provider ${provider.id} quota changed during allocation`
              );
            }
          }

          await tx.leadAssignment.createMany({
            data: selectedProviders.map((provider) => ({
              leadId,
              providerId: provider.id,
            })),
          });

          const nextCursor =
            optionalProviders.length === 0
              ? rotation?.cursor ?? 0
              : (startIndex + 1) % optionalProviders.length;
          await tx.allocationRotation.upsert({
            where: { serviceId: lead.serviceId },
            create: { serviceId: lead.serviceId, cursor: nextCursor },
            update: { cursor: nextCursor },
          });

          await tx.lead.update({
            where: { id: leadId },
            data: { status: "ALLOCATED", pendingReason: null },
          });

          const assignments = await tx.leadAssignment.findMany({
            where: { leadId },
            select: assignmentSelect,
          });

          // Outbox rows commit atomically with the assignments and quota updates.
          await queueAssignmentNotifications(tx, assignments);

          return {
            status: "ALLOCATED",
            assignments,
            pendingReason: null,
          };
        }
      );
    } catch (error) {
      if (!isRetryableConflict(error) || attempt === MAX_TRANSACTION_ATTEMPTS) {
        throw error;
      }

      // Retrying serialization conflicts lets the next attempt see the newest lead and quota state.
    }
  }

  throw new Error("Lead allocation retries were exhausted");
}
