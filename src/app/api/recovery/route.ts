import { after, NextResponse } from "next/server";
import { z } from "zod";
import { recoveryAuthorization } from "@/lib/recovery-auth";
import { dispatchAssignmentNotifications, retryNotifications } from "@/services/notifications";
import { listRecoveryItems, retryPendingAllocations } from "@/services/recovery";

const id = z.string().trim().min(1).max(128);
const limit = z.number().int().min(1).max(5).default(5);
const retrySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("retry-allocations"), leadId: id.optional(), limit }).strict(),
  z.object({ action: z.literal("retry-notifications"), notificationId: id.optional(), limit }).strict(),
]);

function authorize(request: Request) {
  const status = recoveryAuthorization(request);
  if (status === 200) return null;
  return NextResponse.json({ error: status === 503 ? "Recovery is not configured" : "Unauthorized" }, { status });
}

export async function GET(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await listRecoveryItems(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load recovery items" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  const parsed = retrySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid retry request" }, { status: 400 });

  try {
    const data = parsed.data;
    if (data.action === "retry-notifications") {
      const results = await retryNotifications(data.notificationId, data.limit);
      return NextResponse.json({ results }, { status: results[0]?.status === "NOT_FOUND" ? 404 : 200 });
    }
    const results = await retryPendingAllocations(data.leadId, data.limit);
    const assignmentIds = results.flatMap((result) => result.assignmentIds);
    if (assignmentIds.length) {
      after(async () => {
        try { await dispatchAssignmentNotifications(assignmentIds); }
        catch { console.error("Recovery notification dispatch did not complete"); }
      });
    }
    return NextResponse.json({ results }, { status: results[0]?.status === "NOT_FOUND" ? 404 : 200 });
  } catch {
    return NextResponse.json({ error: "Recovery operation could not complete" }, { status: 500 });
  }
}
