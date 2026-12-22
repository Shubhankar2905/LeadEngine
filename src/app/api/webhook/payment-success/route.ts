import { NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/webhook-signature";
import { paymentWebhookSchema } from "@/schemas/payments";
import { PaymentError, processPaymentWebhook } from "@/services/payments";

export async function POST(request: Request) {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook is not configured" }, { status: 503 });

  const signature = request.headers.get("x-webhook-signature");
  let rawBody: Buffer;
  try {
    // Verify the exact received bytes before parsing JSON.
    rawBody = Buffer.from(await request.arrayBuffer());
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (!verifyWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = paymentWebhookSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid webhook payload" }, { status: 400 });

  try {
    const result = await processPaymentWebhook(parsed.data);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PaymentError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Payment webhook failed", error);
    return NextResponse.json({ error: "Could not process webhook" }, { status: 500 });
  }
}
