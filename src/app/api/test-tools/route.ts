import { NextResponse } from "next/server";
import { z } from "zod";
import { recoveryAuthorization } from "@/lib/recovery-auth";
import { generateTestLeads, getTestToolsState, simulatePayment } from "@/services/test-tools";

const id = z.string().trim().min(1).max(128);
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate-leads"), serviceId: id, count: z.union([z.literal(1), z.literal(10), z.literal(20)]) }).strict(),
  z.object({ action: z.literal("simulate-payment"), providerId: id, scenario: z.enum(["success", "failure", "duplicate", "invalid-signature"]) }).strict(),
]);

function authorize(request: Request) {
  const status = recoveryAuthorization(request);
  if (status === 200) return null;
  return NextResponse.json({ error: status === 503 ? "Test tools are not configured" : "Unauthorized" }, { status });
}

export async function GET(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await getTestToolsState(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load test tools data" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid test action" }, { status: 400 });
  try {
    const data = parsed.data;
    if (data.action === "generate-leads") return NextResponse.json(await generateTestLeads(data.serviceId, data.count));
    if (!process.env.PAYMENT_WEBHOOK_SECRET) return NextResponse.json({ error: "Payment webhook is not configured" }, { status: 503 });
    return NextResponse.json(await simulatePayment(data.providerId, data.scenario));
  } catch {
    return NextResponse.json({ error: "Test operation did not complete; refresh to check the stored state" }, { status: 500 });
  }
}
