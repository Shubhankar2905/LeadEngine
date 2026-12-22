import { after, NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { leadSchema } from "@/schemas/leads";
import {
  allocateLead,
  type LeadAllocationResult,
} from "@/services/lead-allocation";
import { dispatchAssignmentNotifications } from "@/services/notifications";

export async function POST(request: NextRequest) {
  try {
    // 1. Read request body

    const body = await request.json().catch(() => null);

    // 2. Validate request body

    const result = leadSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        {
          error: "Validation failed",
          details: result.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = result.data;

    // 3. Check if service exists

    const service = await prisma.service.findUnique({
      where: {
        id: data.serviceId,
      },
    });

    if (!service) {
      return NextResponse.json(
        { error: "Service not found" },
        { status: 404 }
      );
    }

    // 4. Create lead in database

    const lead = await prisma.lead.create({
      data: {
        customerName: data.customerName,
        mobileNumber: data.mobileNumber,
        city: data.city,
        description: data.description,
        serviceId: data.serviceId,
        status: "PENDING_ALLOCATION",
        pendingReason: "Awaiting allocation",
      },
    });

    let allocation: LeadAllocationResult;
    try {
      allocation = await allocateLead(lead.id);
    } catch (error) {
      console.error("Lead allocation failed; leaving the lead pending:", error);

      const pendingReason =
        "Allocation could not be completed due to a temporary error. It can be retried.";
      try {
        await prisma.lead.updateMany({
          where: { id: lead.id, status: "PENDING_ALLOCATION" },
          data: { pendingReason },
        });

        const savedLead = await prisma.lead.findUnique({
          where: { id: lead.id },
          include: {
            assignments: {
              include: {
                provider: {
                  select: { id: true, name: true, providerNumber: true },
                },
              },
            },
          },
        });

        allocation =
          savedLead?.status === "ALLOCATED"
            ? {
                status: "ALLOCATED",
                assignments: savedLead.assignments,
                pendingReason: null,
              }
            : {
                status: "PENDING_ALLOCATION",
                assignments: [],
                pendingReason: savedLead?.pendingReason ?? pendingReason,
              };
      } catch (pendingUpdateError) {
        console.error("Could not update the lead's pending reason:", pendingUpdateError);
        allocation = {
          status: "PENDING_ALLOCATION",
          assignments: [],
          pendingReason,
        };
      }
    }

    if (allocation.status === "ALLOCATED") {
      const assignmentIds = allocation.assignments.map(({ id }) => id);
      after(async () => {
        try {
          await dispatchAssignmentNotifications(assignmentIds);
        } catch {
          // Outbox records remain available to the protected recovery API.
          console.error("Notification dispatch did not complete; retry is available");
        }
      });
    }

    return NextResponse.json(
      {
        message: "Enquiry submitted successfully",
        lead: {
          ...lead,
          status: allocation.status,
          pendingReason: allocation.pendingReason,
        },
        allocation: {
          status: allocation.status,
          assignedProviders: allocation.assignments.map(
            (assignment) => assignment.provider
          ),
          pendingReason: allocation.pendingReason,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    // 5. Handle duplicate enquiries

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        {
          error: "An enquiry already exists for this mobile number and service",
        },
        { status: 409 }
      );
    }

    console.error(error);

    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
