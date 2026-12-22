import Link from "next/link";
import { GitBranch } from "lucide-react";

const links = [{ href: "/request-service", label: "Request service" }, { href: "/dashboard", label: "Dashboard" }, { href: "/test-tools", label: "Test tools" }] as const;

export default function SiteNav() {
  return (
    <header className="border-b bg-background">
      <nav aria-label="Main navigation" className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-x-5 gap-y-2 px-5 py-3 sm:px-8">
        <Link href="/" className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-2"><span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground"><GitBranch className="size-4" aria-hidden="true" /></span>LeadEngine</Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm sm:gap-x-6">
          {links.map(({ href, label }) => <Link href={href} key={href} className="font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2">{label}</Link>)}
        </div>
      </nav>
    </header>
  );
}
