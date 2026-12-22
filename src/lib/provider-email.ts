export type ProviderEmail = {
  notificationId: string;
  to: string;
  providerName: string;
  serviceName: string;
  leadId: string;
};

export type EmailDeliveryMode = "simulate" | "resend";

export async function sendProviderEmail(email: ProviderEmail): Promise<EmailDeliveryMode> {
  const mode = process.env.NOTIFICATION_EMAIL_MODE ?? "resend";
  // Explicit simulation modes never send emails to the seeded example.com addresses.
  if (mode === "simulate") return "simulate";
  if (mode === "fail") throw new Error("Simulated email delivery failure");
  if (mode !== "resend") throw new Error("Unsupported notification email mode");

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFICATION_FROM_EMAIL;
  if (!apiKey || !from) throw new Error("Email delivery is not configured");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `lead-notification/${email.notificationId}`,
    },
    body: JSON.stringify({
      from,
      to: [email.to],
      subject: `New enquiry: ${email.serviceName}`,
      text: `Hello ${email.providerName},\n\nA new enquiry for ${email.serviceName} has been assigned to you.\nLead reference: ${email.leadId}\n\nOpen your LeadEngine dashboard to view the enquiry.`,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Email delivery rejected (HTTP ${response.status})`);
  return "resend";
}
