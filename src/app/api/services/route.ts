import { connection, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  // This query must run for an incoming request rather than during prerendering.
  await connection();
  try {
    const services = await prisma.service.findMany({
      select: {
        id: true,
        name: true,
      },
      orderBy: {
        name: "asc",
      },
    });

    return NextResponse.json(services, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(error);

    return NextResponse.json(
      { error: "Failed to fetch services" },
      { status: 500 }
    );
  }
}
