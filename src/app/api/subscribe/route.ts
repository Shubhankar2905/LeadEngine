import { NextResponse } from "next/server";
import { subscribeSchema } from "@/schemas/payments";
import { PaymentError, requestSubscription } from "@/services/payments";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid provider ID" }, { status: 400 });

  try {
    const result = await requestSubscription(parsed.data.providerId);
    return NextResponse.json(result, { status: result.reused ? 200 : 201 });
  } catch (error) {
    if (error instanceof PaymentError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Subscription request failed", error);
    return NextResponse.json({ error: "Could not request subscription" }, { status: 500 });
  }
}
