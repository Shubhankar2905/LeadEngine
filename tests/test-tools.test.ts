import assert from "node:assert/strict";
import { test } from "node:test";
import { generateTestLeads, simulatePayment } from "../src/services/test-tools";
import { GET, POST } from "../src/app/api/test-tools/route";
import { leadSchema } from "../src/schemas/leads";
import { paymentWebhookSchema } from "../src/schemas/payments";
import { verifyWebhookSignature } from "../src/lib/webhook-signature";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import TestToolsPanel from "../src/components/test-tools/test-tools-panel";

test("the initial rendered panel exposes only the unlock form, not admin controls", () => {
  const html = renderToStaticMarkup(createElement(TestToolsPanel));
  assert.match(html, /Unlock test panel/);
  assert.match(html, /type="password"/);
  assert.doesNotMatch(html, /10 simultaneous|Successful payment|Provider quotas/);
});

test("1, 10 and 20 lead generation submits valid distinct synthetic leads concurrently", async () => {
  for (const count of [1, 10, 20] as const) {
    const numbers = new Set<string>();
    let active = 0;
    let peak = 0;
    const result = await generateTestLeads("service-1", count, async (request) => {
      active++;
      peak = Math.max(peak, active);
      const lead = leadSchema.parse(await request.json());
      assert.equal(lead.serviceId, "service-1");
      assert.match(lead.customerName, /^TEST /);
      assert.ok(!numbers.has(lead.mobileNumber));
      numbers.add(lead.mobileNumber);
      await new Promise((resolve) => setTimeout(resolve, 3));
      active--;
      return Response.json({ lead: { id: lead.customerName }, allocation: { status: "ALLOCATED", assignedProviders: [{ name: "Provider 1" }, { name: "Provider 2" }, { name: "Provider 3" }], pendingReason: null } }, { status: 201 });
    });
    assert.equal(peak, count);
    assert.equal(result.allocated, count);
    assert.equal(result.failed, 0);
    assert.equal(numbers.size, count);
  }
});

test("lead test distinguishes pending allocations from rejected requests", async () => {
  let calls = 0;
  const result = await generateTestLeads("service-1", 10, async () => {
    if (++calls <= 5) return Response.json({ lead: { id: `lead-${calls}` }, allocation: { status: "PENDING_ALLOCATION", assignedProviders: [], pendingReason: "Quota exhausted" } }, { status: 201 });
    return Response.json({ error: "Duplicate enquiry" }, { status: 409 });
  });
  assert.equal(result.pending, 5);
  assert.equal(result.failed, 5);
  assert.equal(result.allocated, 0);
});

test("payment tests sign on the server, exercise replay paths and verify final payment state", async () => {
  const secret = "server-test-secret";
  for (const scenario of ["success", "failure", "duplicate", "invalid-signature"] as const) {
    let status = "PENDING";
    let resets = 0;
    const events: string[] = [];
    const result = await simulatePayment("provider-1", scenario, async (request) => {
      assert.deepEqual(await request.json(), { providerId: "provider-1" });
      return Response.json({ payment: { id: "payment-1", amount: 49900, currency: "INR" } }, { status: 201 });
    }, async (request) => {
      const raw = await request.text();
      if (!verifyWebhookSignature(raw, request.headers.get("x-webhook-signature"), secret)) return Response.json({ error: "Invalid webhook signature" }, { status: 401 });
      const event = paymentWebhookSchema.parse(JSON.parse(raw));
      events.push(event.eventId);
      if (status !== "PENDING") return Response.json({ status, duplicate: true, quotaReset: false });
      status = event.eventType === "payment.success" ? "SUCCESS" : "FAILED";
      if (status === "SUCCESS") resets++;
      return Response.json({ status, duplicate: false, quotaReset: status === "SUCCESS" });
    }, async () => ({ status }), secret);
    assert.equal(result.passed, true);
    assert.ok(!JSON.stringify(result).includes(secret));
    if (scenario === "duplicate") {
      assert.equal(events.length, 3);
      assert.equal(events[0], events[1]);
      assert.notEqual(events[0], events[2]);
    }
    assert.equal(resets, scenario === "success" || scenario === "duplicate" ? 1 : 0);
    if (scenario === "invalid-signature") assert.equal(result.paymentStatus, "PENDING");
  }
});

test("test tools reject unauthorized access and malformed authorized actions before database work", async () => {
  const previous = process.env.RECOVERY_ADMIN_TOKEN;
  const url = "http://localhost/api/test-tools";
  try {
    delete process.env.RECOVERY_ADMIN_TOKEN;
    assert.equal((await GET(new Request(url))).status, 503);
    process.env.RECOVERY_ADMIN_TOKEN = "test-admin-token";
    assert.equal((await GET(new Request(url))).status, 401);
    assert.equal((await POST(new Request(url, { method: "POST", body: JSON.stringify({ action: "generate-leads", serviceId: "service-1", count: 20 }) }))).status, 401);
    const request = new Request(url, { method: "POST", headers: { Authorization: "Bearer test-admin-token" }, body: JSON.stringify({ action: "generate-leads", serviceId: "service-1", count: 1000 }) });
    assert.equal((await POST(request)).status, 400);
  } finally {
    if (previous === undefined) delete process.env.RECOVERY_ADMIN_TOKEN;
    else process.env.RECOVERY_ADMIN_TOKEN = previous;
  }
});
