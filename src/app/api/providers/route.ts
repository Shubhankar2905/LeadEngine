import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const querySchema = z.object({
  search: z.string().trim().max(100).default(""),
  serviceId: z.string().trim().min(1).max(100).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).default(5),
});

function maskMobileNumber(mobileNumber: string) {
  const visibleDigits = mobileNumber.slice(-4);
  return `${"*".repeat(Math.max(0, mobileNumber.length - 4))}${visibleDigits}`;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const pageNumbers = new Map<string, number>();
  const allowedParameters = new Set(["search", "serviceId", "pageSize"]);

  for (const key of params.keys()) {
    if (allowedParameters.has(key)) {
      if (params.getAll(key).length > 1) {
        return NextResponse.json(
          { error: `Query parameter "${key}" must appear only once` },
          { status: 400 }
        );
      }
      continue;
    }

    const pageParameter = /^page\.([A-Za-z0-9_-]+)$/.exec(key);
    const pageValue = params.get(key);
    const parsedPage = z.coerce.number().int().min(1).max(10000).safeParse(pageValue);

    if (
      !pageParameter ||
      pageNumbers.has(pageParameter[1]) ||
      !parsedPage.success
    ) {
      return NextResponse.json(
        { error: `Invalid query parameter "${key}"` },
        { status: 400 }
      );
    }

    pageNumbers.set(pageParameter[1], parsedPage.data);
  }

  const query = querySchema.safeParse({
    search: params.get("search") ?? undefined,
    serviceId: params.get("serviceId") ?? undefined,
    pageSize: params.get("pageSize") ?? undefined,
  });

  if (!query.success) {
    return NextResponse.json(
      { error: "Invalid query parameters", details: query.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  try {
    const [providers, services] = await Promise.all([
      prisma.provider.findMany({
        orderBy: { providerNumber: "asc" },
        select: {
          id: true,
          name: true,
          providerNumber: true,
          isActive: true,
          monthlyQuota: true,
          usedQuota: true,
          quotaPeriodEnd: true,
          services: {
            select: {
              service: {
                select: { id: true, name: true },
              },
            },
          },
          _count: {
            select: { assignments: true },
          },
        },
      }),
      prisma.service.findMany({
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ]);

    if (
      [...pageNumbers.keys()].some(
        (providerId) => !providers.some((provider) => provider.id === providerId)
      )
    ) {
      return NextResponse.json(
        { error: "Pagination contains an unknown provider" },
        { status: 400 }
      );
    }

    if (
      query.data.serviceId &&
      !services.some((service) => service.id === query.data.serviceId)
    ) {
      return NextResponse.json(
        { error: "Unknown service filter" },
        { status: 400 }
      );
    }

    const now = new Date();
    const providerResults = await Promise.all(
      providers.map(async (provider) => {
        const pageSize = query.data.pageSize;
        const requestedPage = pageNumbers.get(provider.id) ?? 1;
        const leadFilter: Prisma.LeadWhereInput = {};

        if (query.data.serviceId) {
          leadFilter.serviceId = query.data.serviceId;
        }

        if (query.data.search) {
          leadFilter.OR = [
            {
              customerName: {
                contains: query.data.search,
                mode: "insensitive",
              },
            },
            {
              mobileNumber: {
                contains: query.data.search,
                mode: "insensitive",
              },
            },
            {
              city: {
                contains: query.data.search,
                mode: "insensitive",
              },
            },
          ];
        }

        const assignmentWhere: Prisma.LeadAssignmentWhereInput = {
          providerId: provider.id,
          lead: { is: leadFilter },
        };

        const totalRecords = await prisma.leadAssignment.count({
          where: assignmentWhere,
        });
        const totalPages = Math.ceil(totalRecords / pageSize);
        const currentPage = Math.min(
          requestedPage,
          Math.max(totalPages, 1)
        );

        const assignments = await prisma.leadAssignment.findMany({
          where: assignmentWhere,
          orderBy: { assignedAt: "desc" },
          skip: (currentPage - 1) * pageSize,
          take: pageSize,
          select: {
            id: true,
            assignedAt: true,
            lead: {
              select: {
                customerName: true,
                mobileNumber: true,
                city: true,
                description: true,
                service: {
                  select: { id: true, name: true },
                },
              },
            },
          },
        });

        const usedQuota =
          provider.quotaPeriodEnd <= now ? 0 : provider.usedQuota;

        return {
          id: provider.id,
          name: provider.name,
          providerNumber: provider.providerNumber,
          isActive: provider.isActive,
          services: provider.services.map(({ service }) => service),
          monthlyQuota: provider.monthlyQuota,
          usedQuota,
          remainingQuota: Math.max(0, provider.monthlyQuota - usedQuota),
          totalLeadsReceived: provider._count.assignments,
          leads: assignments.map(({ id, assignedAt, lead }) => ({
            id,
            customerName: lead.customerName,
            mobileNumber: maskMobileNumber(lead.mobileNumber),
            city: lead.city,
            service: lead.service,
            description: lead.description,
            assignedAt,
          })),
          pagination: {
            totalRecords,
            currentPage,
            totalPages,
            pageSize,
          },
        };
      })
    );

    return NextResponse.json(
      {
        providers: providerResults,
        services,
        refreshedAt: now.toISOString(),
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Failed to fetch provider dashboard data:", error);
    return NextResponse.json(
      { error: "Failed to fetch provider dashboard data" },
      { status: 500 }
    );
  }
}
