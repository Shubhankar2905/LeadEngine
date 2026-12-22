"use client";

import { useRef, useState, type FormEvent } from "react";
import { Activity, FlaskConical, LockKeyhole, RefreshCw, CreditCard, ListChecks, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { generateTestLeads, simulatePayment, TestPaymentScenario } from "@/services/test-tools";

type Snapshot = {
  services: { id: string; name: string }[];
  providers: { id: string; name: string; providerNumber: number; isActive: boolean; monthlyQuota: number; usedQuota: number; remainingQuota: number; subscriptionStatus: string }[];
  pendingLeads: { id: string; pendingReason: string | null; createdAt: string; service: { name: string } }[];
  notifications: { id: string; status: string; retryCount: number; failureReason: string | null; lastAttemptAt: string | null; assignment: { leadId: string; provider: { name: string } } }[];
  emailMode: string;
  refreshedAt: string;
};

type LeadResult = Awaited<ReturnType<typeof generateTestLeads>>;
type PaymentResult = Awaited<ReturnType<typeof simulatePayment>>;
type RetryResult = { results: { status: string; leadId?: string; notificationId?: string; pendingReason?: string | null; reason?: string; assignmentIds?: string[]; mode?: string }[] };
type OperationResult = { title: string; kind: "leads"; data: LeadResult } | { title: string; kind: "payment"; data: PaymentResult } | { title: string; kind: "retry"; data: RetryResult };

class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function api<T>(path: string, token: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.error ?? `Request failed (${response.status})`, response.status);
  return data as T;
}

function Status({ value }: {value: string}) {
  const positive = ["ALLOCATED", "SUCCESS", "SENT", "ACTIVE", "PASS"].includes(value);
  const negative = ["FAILED", "ERROR", "NOT_FOUND", "FAIL", "EXPIRED"].includes(value);
  return <Badge variant={negative ? "destructive" : positive ? "outline" : "secondary"} className={positive ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : ""}>{value.replaceAll("_", " ")}</Badge>;
}

function ResultCard({ result }: { result: OperationResult }) {
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><ListChecks className="size-4" /> {result.title}</CardTitle><CardDescription>Latest operation result</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {result.kind === "leads" && <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[["Submitted", result.data.count], ["Allocated", result.data.allocated], ["Pending", result.data.pending], ["Errors", result.data.failed]].map(([label, value]) => <div key={label} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-2xl font-semibold tabular-nums">{value}</p></div>)}
          </div>
          <p className="text-xs text-muted-foreground">Completed in {(result.data.elapsedMs / 1000).toFixed(2)}s. Pending allocations may be expected when providers reach their quota.</p>
          <div className="max-h-80 overflow-auto rounded-lg border">
            <Table><TableHeader><TableRow><TableHead>Enquiry</TableHead><TableHead>Status</TableHead><TableHead>Providers / reason</TableHead><TableHead>HTTP</TableHead></TableRow></TableHeader><TableBody>
              {result.data.results.map((item) => <TableRow key={item.index}><TableCell className="font-medium">{item.name}</TableCell><TableCell><Status value={item.status} /></TableCell><TableCell className="max-w-md whitespace-normal text-xs">{item.providers.join(", ") || item.reason || "—"}</TableCell><TableCell>{item.httpStatus}</TableCell></TableRow>)}
            </TableBody></Table>
          </div>
        </>}
        {result.kind === "payment" && <>
          <div className="flex flex-wrap items-center gap-3"><Status value={result.data.passed ? "PASS" : "FAIL"} /><span className="text-sm">Stored payment: {result.data.paymentStatus ?? "—"}</span><span className="break-all text-xs text-muted-foreground">{result.data.paymentId ?? ""}</span></div>
          {"error" in result.data && result.data.error && <p className="text-sm text-destructive">{result.data.error}</p>}
          <div className="overflow-x-auto rounded-lg border"><Table><TableHeader><TableRow><TableHead>Callback</TableHead><TableHead>HTTP</TableHead><TableHead>Result</TableHead><TableHead>Replay</TableHead><TableHead>Quota reset</TableHead></TableRow></TableHeader><TableBody>
            {result.data.attempts.map((attempt, index) => <TableRow key={index}><TableCell>{attempt.label}</TableCell><TableCell>{attempt.httpStatus}</TableCell><TableCell className="whitespace-normal">{attempt.result.status ?? attempt.result.error ?? "—"}</TableCell><TableCell>{attempt.result.duplicate === undefined ? "—" : attempt.result.duplicate ? "Yes" : "No"}</TableCell><TableCell>{attempt.result.quotaReset === undefined ? "—" : attempt.result.quotaReset ? "Yes" : "No"}</TableCell></TableRow>)}
          </TableBody></Table></div>
        </>}
        {result.kind === "retry" && (result.data.results.length ? <div className="space-y-2">{result.data.results.map((item, index) => <div key={index} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"><div className="min-w-0"><p className="break-all font-mono text-xs">{item.leadId ?? item.notificationId}</p><p className="text-xs text-muted-foreground">{item.pendingReason ?? item.reason ?? (item.assignmentIds ? `${item.assignmentIds.length} assignments` : item.mode ? `Delivery: ${item.mode}` : "Completed")}</p></div><Status value={item.status} /></div>)}</div> : <p className="text-sm text-muted-foreground">No eligible items to retry.</p>)}
        <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">View raw response</summary><pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-muted p-3 whitespace-pre-wrap break-all">{JSON.stringify(result.data, null, 2)}</pre></details>
      </CardContent>
    </Card>
  );
}

export default function TestToolsPanel() {
  const [enteredToken, setEnteredToken] = useState("");
  const [token, setToken] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [serviceId, setServiceId] = useState("");
  const [providerId, setProviderId] = useState("");
  const [busy, setBusy] = useState("");
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<OperationResult | null>(null);

  function applySnapshot(data: Snapshot) {
    setSnapshot(data);
    setServiceId((old) => data.services.some((item) => item.id === old) ? old : data.services[0]?.id ?? "");
    setProviderId((old) => data.providers.some((item) => item.id === old) ? old : data.providers[0]?.id ?? "");
  }

  function logout() { setToken(""); setEnteredToken(""); setSnapshot(null); setResult(null); }
  function showError(err: unknown) {
    if (err instanceof ApiError && err.status === 401) logout();
    setError(err instanceof Error ? err.message : "Something went wrong");
  }

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy("Unlocking…"); setError("");
    try {
      const value = enteredToken.trim();
      const data = await api<Snapshot>("/api/test-tools", value);
      setToken(value); setEnteredToken(""); applySnapshot(data);
    } catch (err) { showError(err); }
    finally { lock.current = false; setBusy(""); }
  }

  async function run(title: string, task: () => Promise<OperationResult | void>) {
    if (lock.current) return;
    lock.current = true; setBusy(title); setError("");
    try {
      const output = await task();
      if (output) setResult(output);
      applySnapshot(await api<Snapshot>("/api/test-tools", token));
    } catch (err) { showError(err); }
    finally { lock.current = false; setBusy(""); }
  }

  const generate = (count: 1 | 10 | 20) => run(`Generate ${count} lead${count > 1 ? "s" : ""}`, async () => ({
    title: `Generated ${count} test lead${count > 1 ? "s" : ""}`, kind: "leads",
    data: await api<LeadResult>("/api/test-tools", token, { action: "generate-leads", count, serviceId }),
  }));
  const payment = (scenario: TestPaymentScenario, title: string) => run(title, async () => ({
    title, kind: "payment", data: await api<PaymentResult>("/api/test-tools", token, { action: "simulate-payment", providerId, scenario }),
  }));
  const retry = (action: "retry-allocations" | "retry-notifications", id?: string) => {
    const title = action === "retry-allocations" ? "Retry lead allocations" : "Retry notifications";
    return run(title, async () => ({ title, kind: "retry", data: await api<RetryResult>("/api/recovery", token, { action, ...(id ? action === "retry-allocations" ? { leadId: id } : { notificationId: id } : {}) }) }));
  };

  if (!snapshot || !token) return (
    <main className="grid min-h-screen place-items-center bg-muted/30 px-4 py-12">
      <Card className="w-full max-w-md shadow-sm">
        <CardHeader className="space-y-2"><div className="grid size-11 place-items-center rounded-xl border bg-muted"><LockKeyhole className="size-5" /></div><CardTitle className="text-2xl">Test tools</CardTitle><CardDescription>Restricted to authorized LeadEngine operators.</CardDescription></CardHeader>
        <CardContent><form onSubmit={unlock} className="space-y-4"><div className="space-y-2"><label htmlFor="admin-token" className="text-sm font-medium">Recovery admin token</label><Input id="admin-token" type="password" autoComplete="off" required value={enteredToken} onChange={(event) => setEnteredToken(event.target.value)} placeholder="Enter your admin token" /></div>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<Button type="submit" disabled={!!busy || !enteredToken.trim()} className="w-full">{busy || "Unlock test panel"}</Button><p className="text-xs text-muted-foreground">Use the server&apos;s RECOVERY_ADMIN_TOKEN. The token is not saved in browser storage.</p></form></CardContent>
      </Card>
    </main>
  );

  const disabled = !!busy;
  return (
    <main className="min-h-screen bg-muted/30">
      <div className="mx-auto max-w-screen-xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
          <div><div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground"><FlaskConical className="size-4" /> LeadEngine / Testing</div><h1 className="text-3xl font-semibold tracking-tight">Test tools</h1><p className="mt-1 text-sm text-muted-foreground">Test lead distribution, payment callbacks and recovery against your database.</p></div>
          <div className="flex flex-wrap items-center gap-2"><a href="/dashboard" className="px-2 text-sm underline underline-offset-4">Dashboard</a><Button variant="outline" onClick={() => run("Refreshing data", async () => {})} disabled={disabled}><RefreshCw className="size-4" /> Refresh</Button><Button variant="outline" onClick={logout} disabled={disabled}><LogOut className="size-4" /> Lock</Button></div>
        </header>
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200"><strong>Test database changes:</strong> Leads and payments are saved, and successful payment tests reset the chosen provider&apos;s quota. Email mode: <strong>{snapshot.emailMode}</strong>. Use a dedicated demo database and simulation mode to avoid sending real emails.</div>
        {error && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
        {busy && <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><RefreshCw className="size-4 animate-spin" /> {busy}…</div>}
        <div className="grid gap-4 md:grid-cols-2">
          <Card><CardHeader><CardTitle className="flex items-center gap-2"><Activity className="size-4" /> Lead generation</CardTitle><CardDescription>Submit one or multiple concurrent enquiries through the lead API.</CardDescription></CardHeader><CardContent className="space-y-4"><div className="space-y-2"><label htmlFor="test-service" className="text-sm font-medium">Service</label><NativeSelect id="test-service" className="w-full" value={serviceId} disabled={disabled} onChange={(e) => setServiceId(e.target.value)}>{snapshot.services.length === 0 && <NativeSelectOption value="">No services found</NativeSelectOption>}{snapshot.services.map((service) => <NativeSelectOption key={service.id} value={service.id}>{service.name}</NativeSelectOption>)}</NativeSelect></div><div className="flex flex-wrap gap-2"><Button disabled={disabled || !serviceId} onClick={() => generate(1)}>Generate 1 lead</Button><Button variant="outline" disabled={disabled || !serviceId} onClick={() => generate(10)}>10 simultaneous</Button><Button variant="outline" disabled={disabled || !serviceId} onClick={() => generate(20)}>20 simultaneous</Button></div></CardContent></Card>
          <Card><CardHeader><CardTitle className="flex items-center gap-2"><CreditCard className="size-4" /> Payment webhooks</CardTitle><CardDescription>Test actual payment state changes and signature validation.</CardDescription></CardHeader><CardContent className="space-y-4"><div className="space-y-2"><label htmlFor="test-provider" className="text-sm font-medium">Provider</label><NativeSelect id="test-provider" className="w-full" value={providerId} disabled={disabled} onChange={(e) => setProviderId(e.target.value)}>{snapshot.providers.length === 0 && <NativeSelectOption value="">No providers found</NativeSelectOption>}{snapshot.providers.map((provider) => <NativeSelectOption key={provider.id} value={provider.id}>{provider.name}</NativeSelectOption>)}</NativeSelect></div><div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><Button disabled={disabled || !providerId} onClick={() => payment("success", "Successful payment")}>Successful payment</Button><Button variant="outline" disabled={disabled || !providerId} onClick={() => payment("failure", "Failed payment")}>Failed payment</Button><Button variant="outline" disabled={disabled || !providerId} onClick={() => payment("duplicate", "Duplicate webhooks")}>Duplicate webhooks</Button><Button variant="outline" disabled={disabled || !providerId} onClick={() => payment("invalid-signature", "Invalid signature")}>Invalid signature</Button></div></CardContent></Card>
        </div>
        {result && <ResultCard result={result} />}
        <Card><CardHeader><CardTitle>Provider quotas</CardTitle><CardDescription>Current monthly capacity · Updated {new Date(snapshot.refreshedAt).toLocaleTimeString()}</CardDescription></CardHeader><CardContent><div className="overflow-auto"><Table><TableHeader><TableRow><TableHead>Provider</TableHead><TableHead>Subscription</TableHead><TableHead>Quota</TableHead><TableHead>Used</TableHead><TableHead>Remaining</TableHead><TableHead className="min-w-28">Usage</TableHead></TableRow></TableHeader><TableBody>{snapshot.providers.map((p) => <TableRow key={p.id}><TableCell className="font-medium">{p.name}{!p.isActive && <Badge className="ml-2" variant="outline">Inactive</Badge>}</TableCell><TableCell><Status value={p.subscriptionStatus} /></TableCell><TableCell>{p.monthlyQuota}</TableCell><TableCell>{p.usedQuota}</TableCell><TableCell className="font-semibold tabular-nums">{p.remainingQuota}</TableCell><TableCell><Progress value={p.monthlyQuota > 0 ? Math.min(100, p.usedQuota / p.monthlyQuota * 100) : 0} aria-label={`${p.name} quota used`} /></TableCell></TableRow>)}</TableBody></Table>{snapshot.providers.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No providers in the database.</p>}</div></CardContent></Card>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle>Pending allocations</CardTitle><Button variant="outline" size="sm" disabled={disabled || !snapshot.pendingLeads.length} onClick={() => retry("retry-allocations")}>Retry next 5</Button></div><CardDescription>{snapshot.pendingLeads.length} shown · Allocate when providers become available.</CardDescription></CardHeader><CardContent><div className="max-h-96 space-y-2 overflow-auto">{snapshot.pendingLeads.length === 0 ? <p className="rounded-lg border p-4 text-sm text-muted-foreground">No pending leads.</p> : snapshot.pendingLeads.map((lead) => <div key={lead.id} className="flex items-start justify-between gap-3 rounded-lg border p-3"><div className="min-w-0 space-y-1"><p className="text-sm font-medium">{lead.service.name}</p><p className="break-all font-mono text-xs text-muted-foreground">{lead.id}</p><p className="text-xs text-muted-foreground">{lead.pendingReason ?? "Awaiting allocation"}</p></div><Button size="sm" variant="outline" disabled={disabled} onClick={() => retry("retry-allocations", lead.id)}>Retry</Button></div>)}</div></CardContent></Card>
          <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle>Notification recovery</CardTitle><Button variant="outline" size="sm" disabled={disabled || !snapshot.notifications.length} onClick={() => retry("retry-notifications")}>Retry next 5</Button></div><CardDescription>{snapshot.notifications.length} shown · Pending and failed delivery attempts.</CardDescription></CardHeader><CardContent><div className="max-h-96 space-y-2 overflow-auto">{snapshot.notifications.length === 0 ? <p className="rounded-lg border p-4 text-sm text-muted-foreground">No pending or failed notifications.</p> : snapshot.notifications.map((notification) => <div key={notification.id} className="flex items-start justify-between gap-3 rounded-lg border p-3"><div className="min-w-0 space-y-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-medium">{notification.assignment.provider.name}</p><Status value={notification.status} /></div><p className="break-all font-mono text-xs text-muted-foreground">{notification.assignment.leadId}</p><p className="text-xs text-muted-foreground">{notification.retryCount} attempt(s) · {notification.failureReason ?? "Waiting for delivery"}</p></div><Button size="sm" variant="outline" disabled={disabled} onClick={() => retry("retry-notifications", notification.id)}>Retry</Button></div>)}</div></CardContent></Card>
        </div>
      </div>
    </main>
  );
}
