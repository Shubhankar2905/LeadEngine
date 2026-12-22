import { z } from "zod";

export const leadSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, "Customer name is required")
    .max(100),

  mobileNumber: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, "Enter a valid mobile number"),

  city: z
    .string()
    .trim()
    .min(2, "City is required")
    .max(100),

  serviceId: z
    .string()
    .min(1, "Please select a service"),

  description: z
    .string()
    .trim()
    .min(10, "Description must contain at least 10 characters")
    .max(1000),
});

export type LeadInput = z.infer<typeof leadSchema>;