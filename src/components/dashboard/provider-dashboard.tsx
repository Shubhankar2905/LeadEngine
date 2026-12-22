"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Search,
  Users,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const POLL_INTERVAL_MS = 5000;
const PAGE_SIZE = 5;

type Service = {
  id: string;
  name: string;
};

type ProviderLead = {
  id: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  service: Service;
  description: string;
  assignedAt: string;
};

type Provider = {
  id: string;
  name: string;
  providerNumber: number;
  isActive: boolean;
  services: Service[];
  monthlyQuota: number;
  usedQuota: number;
  remainingQuota: number;
  totalLeadsReceived: number;
  leads: ProviderLead[];
  pagination: {
    totalRecords: number;
    currentPage: number;
    totalPages: number;
    pageSize: number;
  };
};

type DashboardData = {
  providers: Provider[];
  services: Service[];
  refreshedAt: string;
};

function DashboardSkeleton() {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      {Array.from({ length: 4 }, (_, index) => (
        <Card key={index}>
          <CardHeader>
            <Skeleton className="h-6 w-40" />
            <Skeleton className="mt-2 h-4 w-56" />
          </CardHeader>
          <CardContent className="space-y-5">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-36 w-full" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function formatAssignmentDate(date: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(date));
}

function ProviderCard({
  provider,
  onPageChange,
}: {
  provider: Provider;
  onPageChange: (providerId: string, page: number) => void;
}) {
  const usage =
    provider.monthlyQuota > 0
      ? Math.min(100, (provider.usedQuota / provider.monthlyQuota) * 100)
      : 0;
  const displayedPageCount = Math.max(provider.pagination.totalPages, 1);

  return (
    <Card className="border-0 shadow-sm ring-1 ring-foreground/10">
      <CardHeader className="gap-4 border-b bg-muted/20 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-lg">{provider.name}</CardTitle>
            <Badge variant={provider.isActive ? "default" : "outline"}>
              {provider.isActive ? "Active" : "Inactive"}
            </Badge>
          </div>
          <CardDescription>
            Provider #{provider.providerNumber} ·{" "}
            {provider.services.length}{" "}
            {provider.services.length === 1 ? "service" : "services"}
          </CardDescription>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {provider.services.length > 0 ? (
              provider.services.map((service) => (
                <Badge key={service.id} variant="secondary">
                  {service.name}
                </Badge>
              ))
            ) : (
              <span className="text-xs text-muted-foreground">
                No services configured
              </span>
            )}
          </div>
        </div>
        <div className="rounded-lg border bg-background px-3 py-2 text-right">
          <p className="text-xs text-muted-foreground">All-time leads</p>
          <p className="text-xl font-semibold tabular-nums">
            {provider.totalLeadsReceived}
          </p>
        </div>
      </CardHeader>

      <CardContent className="space-y-6 pt-5">
        <section aria-label={`${provider.name} quota`}>
          <div className="mb-3 grid grid-cols-3 gap-3">
            <div>
              <p className="text-xs text-muted-foreground">Monthly quota</p>
              <p className="mt-1 font-semibold tabular-nums">
                {provider.monthlyQuota}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Used this period</p>
              <p className="mt-1 font-semibold tabular-nums">
                {provider.usedQuota}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Remaining</p>
              <p className="mt-1 font-semibold tabular-nums">
                {provider.remainingQuota}
              </p>
            </div>
          </div>
          <Progress value={usage} aria-label={`${Math.round(usage)}% quota used`} />
          <p className="mt-2 text-right text-xs text-muted-foreground">
            {Math.round(usage)}% used
          </p>
        </section>

        <section aria-label={`${provider.name} assigned enquiries`}>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Assigned enquiries</h2>
            <span className="text-xs text-muted-foreground">
              {provider.pagination.totalRecords} matching{" "}
              {provider.pagination.totalRecords === 1 ? "lead" : "leads"}
            </span>
          </div>

          {provider.leads.length === 0 ? (
            <Empty className="min-h-36 border">
              <EmptyTitle>No matching enquiries</EmptyTitle>
              <EmptyDescription>
                Try changing the search or service filter.
              </EmptyDescription>
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>City</TableHead>
                  <TableHead>Service</TableHead>
                  <TableHead>Requirement</TableHead>
                  <TableHead>Assigned</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {provider.leads.map((lead) => (
                  <TableRow key={lead.id}>
                    <TableCell>
                      <p className="font-medium">{lead.customerName}</p>
                      <p className="text-xs text-muted-foreground">
                        {lead.mobileNumber}
                      </p>
                    </TableCell>
                    <TableCell>{lead.city}</TableCell>
                    <TableCell>{lead.service.name}</TableCell>
                    <TableCell className="max-w-56 whitespace-normal">
                      {lead.description}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatAssignmentDate(lead.assignedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <div className="mt-4 flex items-center justify-between border-t pt-3">
            <p className="text-xs text-muted-foreground">
              Page {provider.pagination.currentPage} of {displayedPageCount}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Previous page for ${provider.name}`}
                disabled={provider.pagination.currentPage <= 1}
                onClick={() =>
                  onPageChange(
                    provider.id,
                    provider.pagination.currentPage - 1
                  )
                }
              >
                <ChevronLeft />
                Previous
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Next page for ${provider.name}`}
                disabled={
                  provider.pagination.currentPage >=
                  provider.pagination.totalPages
                }
                onClick={() =>
                  onPageChange(
                    provider.id,
                    provider.pagination.currentPage + 1
                  )
                }
              >
                Next
                <ChevronRight />
              </Button>
            </div>
          </div>
        </section>
      </CardContent>
    </Card>
  );
}

export default function ProviderDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [search, setSearch] = useState("");
  const [committedSearch, setCommittedSearch] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [providerPages, setProviderPages] = useState<Record<string, number>>(
    {}
  );
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    const timeout = setTimeout(
      () => setCommittedSearch(search.trim()),
      250
    );
    return () => clearTimeout(timeout);
  }, [search]);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let pollTimeout: ReturnType<typeof setTimeout>;
    let controller: AbortController | undefined;

    async function refresh() {
      if (inFlight) {
        return;
      }
      inFlight = true;
      controller = new AbortController();
      const requestController = controller;
      const params = new URLSearchParams({
        search: committedSearch,
        pageSize: String(PAGE_SIZE),
      });

      if (serviceId) {
        params.set("serviceId", serviceId);
      }
      for (const [providerId, page] of Object.entries(providerPages)) {
        params.set(`page.${providerId}`, String(page));
      }

      try {
        const response = await fetch(`/api/providers?${params.toString()}`, {
          signal: requestController.signal,
          cache: "no-store",
        });
        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error ?? "Could not load providers");
        }
        if (active) {
          setData(result as DashboardData);
          setError(null);
        }
      } catch (fetchError) {
        if (active && !requestController.signal.aborted) {
          setError(
            fetchError instanceof Error
              ? fetchError.message
              : "Could not load provider data"
          );
        }
      } finally {
        inFlight = false;
        if (active) {
          pollTimeout = setTimeout(refresh, POLL_INTERVAL_MS);
        }
      }
    }

    void refresh();

    return () => {
      active = false;
      clearTimeout(pollTimeout);
      controller?.abort();
    };
  }, [committedSearch, serviceId, providerPages, retryToken]);

  function changePage(providerId: string, page: number) {
    setProviderPages((current) => ({ ...current, [providerId]: page }));
  }

  function resetProviderPages() {
    setProviderPages((current) =>
      Object.keys(current).length === 0 ? current : {}
    );
  }

  function updateSearch(value: string) {
    setSearch(value);
    resetProviderPages();
  }

  function updateService(value: string) {
    setServiceId(value);
    resetProviderPages();
  }

  const totalLeads = data?.providers.reduce(
    (total, provider) => total + provider.totalLeadsReceived,
    0
  );
  const loading = data === null && error === null;

  return (
    <main className="min-h-screen bg-muted/30">
      <div className="mx-auto max-w-screen-2xl space-y-7 px-4 py-8 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-5 border-b pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-2 text-sm font-medium text-muted-foreground">
              Lead distribution
            </p>
            <h1 className="text-3xl font-semibold tracking-tight">
              Provider dashboard
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Monitor provider capacity and assigned enquiries. Live updates
              every 5 seconds.
            </p>
          </div>
          <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3">
            <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Users className="size-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Providers</p>
              <p className="font-semibold tabular-nums">
                {data?.providers.length ?? "—"}
              </p>
            </div>
            <div className="ml-3 border-l pl-4">
              <p className="text-xs text-muted-foreground">Leads received</p>
              <p className="font-semibold tabular-nums">
                {totalLeads ?? "—"}
              </p>
            </div>
          </div>
        </header>

        <section
          aria-label="Filter providers and enquiries"
          className="flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative max-w-xl flex-1">
            <Search
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(event) => updateSearch(event.target.value)}
              placeholder="Search customer, mobile number or city"
              aria-label="Search customer, mobile number or city"
              className="h-10 pl-9"
            />
          </div>
          <NativeSelect
            value={serviceId}
            onChange={(event) => updateService(event.target.value)}
            aria-label="Filter by service"
            className="w-full sm:w-60"
          >
            <NativeSelectOption value="">All services</NativeSelectOption>
            {data?.services.map((service) => (
              <NativeSelectOption key={service.id} value={service.id}>
                {service.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </section>

        {error && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertTitle>
              {data ? "Dashboard refresh failed" : "Dashboard unavailable"}
            </AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {data
                  ? "Showing the most recently loaded data. "
                  : ""}
                {error}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setError(null);
                  setRetryToken((value) => value + 1);
                }}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {loading && !data ? (
          <DashboardSkeleton />
        ) : data && data.providers.length > 0 ? (
          <div className="grid gap-5 xl:grid-cols-2">
            {data.providers.map((provider) => (
              <ProviderCard
                key={provider.id}
                provider={provider}
                onPageChange={changePage}
              />
            ))}
          </div>
        ) : data ? (
          <Empty className="min-h-64 bg-card">
            <EmptyTitle>No providers found</EmptyTitle>
            <EmptyDescription>
              Add providers to the database to view their lead distribution.
            </EmptyDescription>
          </Empty>
        ) : null}
      </div>
    </main>
  );
}
