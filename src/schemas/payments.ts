import { z } from "zod";

const id = z.string().trim().min(1).max(128);

export const subscribeSchema = z.object({ providerId: id }).strict();

export const paymentWebhookSchema = z.object({
  eventId: id,
  paymentId: id,
  eventType: z.enum(["payment.success", "payment.failed"]),
  amount: z.number().int().positive().max(2147483647),
  currency: z.literal("INR"),
}).strict();

export type PaymentWebhook = z.infer<typeof paymentWebhookSchema>;
