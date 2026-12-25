// Home: the work that is waiting, then the figures and order progress for the chosen period, then the recent documents.
// The waiting work covers every order, whatever the period. While a period loads the previous one stays on screen, and
// before the first answer every figure is a dash, so nothing changes size (C8). No insights (INV-87).
import type { DashboardRange } from "@senstosales/domain";
import { fmtMoneyCompact, type RouteOutput } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { apiQuery } from "../../../lib/api.ts";
import { ButtonGroup, PageHeader, StatCard, StatCardRow } from "../../common/index.ts";
import { OrderProgress } from "./OrderProgress.tsx";
import { RecentDocuments } from "./RecentDocuments.tsx";
import { WorkList } from "./WorkList.tsx";

// The current FY first and by default, so the screen is never empty for want of this month's POs (owner, 2026-10-15).
const RANGES = [
  { id: "fy", label: "This financial year" },
  { id: "month", label: "This month" },
  { id: "30d", label: "Last 30 days" },
  { id: "all", label: "All time" },
] as const satisfies ReadonlyArray<{ id: DashboardRange; label: string }>;

const summaryOf = (range: DashboardRange) => apiQuery("dashboard.summary", { query: { range } });

/** The period's four figures, each a dash until it is known. */
function Figures({ summary }: { readonly summary: RouteOutput<"dashboard.summary"> | undefined }) {
  const days = summary?.avgLeadTimeDays ?? null;
  return (
    <StatCardRow>
      <StatCard title="Value of orders" value={summary ? fmtMoneyCompact(summary.poValue) : "—"} />
      <StatCard title="Invoiced" value={summary ? fmtMoneyCompact(summary.invoicedValue) : "—"} />
      <StatCard title="Left to send" value={summary ? fmtMoneyCompact(summary.pendingDispatchValue) : "—"} />
      <StatCard
        title="Average time, order to receipt"
        value={days === null ? "—" : `${days} ${days === 1 ? "day" : "days"}`}
      />
    </StatCardRow>
  );
}

export function DashboardScreen() {
  const [range, setRange] = useState<DashboardRange>("fy");
  const work = useQuery(summaryOf("all"));
  const period = useQuery(summaryOf(range));
  const activity = useQuery(apiQuery("dashboard.activity"));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Home" subtitle="What needs to be done, and how your orders are going." />
      <WorkList summary={work.data} error={work.error} />
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-3">
          <h2 className="shrink-0 role-section-title">Your figures</h2>
          {period.isError && (
            <p role="alert" className="truncate role-helper-text text-error">
              The figures could not be read. {period.error.message}
            </p>
          )}
        </div>
        <ButtonGroup label="Period" options={RANGES} value={range} onChange={setRange} />
      </div>
      <Figures summary={period.data} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <OrderProgress funnel={period.data?.funnel} />
        <RecentDocuments items={activity.data} error={activity.error} />
      </div>
    </div>
  );
}
