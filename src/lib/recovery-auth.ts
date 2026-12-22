import { createHash, timingSafeEqual } from "node:crypto";

export function recoveryAuthorization(request: Request, secret = process.env.RECOVERY_ADMIN_TOKEN): 200 | 401 | 503 {
  if (!secret) return 503;
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return 401;
  const received = authorization.slice(7);
  // Hash both inputs to a common length for a constant-time comparison.
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(received), hash(secret)) ? 200 : 401;
}
