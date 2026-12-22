import Link from "next/link";
import { ArrowDown, ArrowRight, ChartNoAxesCombined, ClipboardList, FlaskConical, GitBranch, ShieldCheck } from "lucide-react";

const areas = [
  { icon: ClipboardList, title: "Request a service", description: "Submit an enquiry for one of the three available services.", href: "/request-service", action: "Submit an enquiry" },
  { icon: ChartNoAxesCombined, title: "Provider dashboard", description: "View assigned enquiries, provider capacity and monthly quota usage.", href: "/dashboard", action: "Open dashboard" },
  { icon: FlaskConical, title: "Test tools", description: "Run concurrent requests, test payment webhooks and retry failed operations.", href: "/test-tools", action: "Open protected panel" },
] as const;

export default function Home() {
  return (
    <main className="flex flex-1 flex-col bg-background">
      <section className="border-b bg-muted/25">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400"><GitBranch className="size-4" /> Automated lead distribution</div>
            <h1 className="max-w-xl text-4xl leading-[1.12] font-semibold tracking-tight sm:text-5xl lg:text-6xl">Every enquiry.<br />The right providers.</h1>
            <p className="max-w-lg text-base leading-relaxed text-muted-foreground sm:text-lg">LeadEngine connects customers with eligible service providers, balances their capacity, and keeps every assignment accountable.</p>
            <div className="flex flex-wrap gap-3">
              <Link href="/request-service" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2">Request a service <ArrowRight className="size-4" /></Link>
              <Link href="/dashboard" className="inline-flex min-h-11 items-center rounded-lg border bg-card px-5 py-3 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2">View dashboard</Link>
            </div>
            <dl className="grid max-w-lg grid-cols-3 gap-3 border-t pt-5 sm:gap-5">
              <div><dt className="text-xs text-muted-foreground sm:text-sm">Services</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">3</dd></div>
              <div><dt className="text-xs text-muted-foreground sm:text-sm">Seeded providers</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">8</dd></div>
              <div><dt className="text-xs text-muted-foreground sm:text-sm">Monthly lead quota</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">10</dd></div>
            </dl>
          </div>
          <div className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6" aria-label="Illustrative allocation workflow">
            <div className="mb-5 flex items-center justify-between gap-2 border-b pb-4"><div><h2 className="font-semibold">How allocation works</h2><p className="mt-1 text-xs text-muted-foreground">Example: Service 1</p></div><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"><GitBranch className="size-5" /></div></div>
            <div className="mx-auto max-w-sm rounded-lg border bg-muted/40 p-3 text-center"><p className="text-sm font-semibold">Customer enquiry</p><p className="mt-1 text-xs text-muted-foreground">Validated and saved</p></div>
            <ArrowDown className="mx-auto my-2 size-4 text-muted-foreground" aria-hidden="true" />
            <div className="mx-auto max-w-sm rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-center"><div className="flex items-center justify-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4 text-emerald-700 dark:text-emerald-400" /> Allocation engine</div><p className="mt-1 text-xs text-muted-foreground">Eligibility · monthly quota · fair rotation</p></div>
            <ArrowDown className="mx-auto my-2 size-4 text-muted-foreground" aria-hidden="true" />
            <div className="grid grid-cols-3 gap-2">
              {[{ name: "Provider 1", role: "Mandatory" }, { name: "Provider 2", role: "Rotating" }, { name: "Provider 3", role: "Rotating" }].map((provider) => <div key={provider.name} className="rounded-lg border p-2.5 text-center sm:p-3"><p className="text-xs font-semibold sm:text-sm">{provider.name}</p><p className="mt-1 text-[11px] text-muted-foreground sm:text-xs">{provider.role}</p></div>)}
            </div>
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">When three eligible providers are not available, the enquiry stays pending for recovery instead of breaking allocation rules.</p>
          </div>
        </div>
      </section>
      <section className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-12">
        <h2 className="mb-5 text-xl font-semibold tracking-tight">Explore LeadEngine</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {areas.map(({ icon: Icon, title, description, href, action }) => (
            <Link key={href} href={href} className="group flex flex-col rounded-xl border bg-card p-5 transition-colors hover:border-foreground/35 focus-visible:outline-2 focus-visible:outline-offset-2">
              <div className="mb-4 grid size-10 place-items-center rounded-lg bg-muted"><Icon className="size-5" aria-hidden="true" /></div>
              <h3 className="text-base font-semibold">{title}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
              <span className="mt-5 flex items-center gap-2 text-sm font-medium">{action}<ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" /></span>
            </Link>
          ))}
        </div>
      </section>
      <footer className="mt-auto border-t"><div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 px-5 py-5 text-xs text-muted-foreground sm:px-8"><span>LeadEngine</span><span>Lead generation &amp; automatic distribution system</span></div></footer>
    </main>
  );
}
