import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyWebhookSignature(
  body: Buffer | string,
  signature: string | null,
  secret: string
): boolean {
  if (!secret || !signature || !/^[0-9a-f]{64}$/i.test(signature)) {
    return false;
  }

  const expected = createHmac("sha256", secret).update(body).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
