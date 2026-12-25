// Home's "Work waiting for you": one row per kind of job that exists, with its count, why it matters and its button.
import { fmtCount, fmtMoneyCompact, type RouteOutput } from "@senstosales/schemas";
import { Link, linkOptions } from "@tanstack/react-router";

import { AlertTriangle, CheckCircle, Clock, DeliveryChallan, type Icon, Invoice, Loading } from "../../../lib/icons.ts";
import { cn } from "../../../lib/cn.ts";
import { Button } from "../../common/index.ts";

type Summary = RouteOutput<"dashboard.summary">;

/** `1 challan has`, `3 challans have`: the count with the words that agree with it. */
const count = (n: number, one: string, many: string): string => `${fmtCount(n)} ${n === 1 ? one : many}`;

const lateLink = linkOptions({ to: "/delivery-tracker", search: { status: "overdue" } });
const invoiceLink = linkOptions({ to: "/invoice/create" });
const challanLink = linkOptions({ to: "/dc/create" });
const mismatchLink = linkOptions({ to: "/deviations" });

interface Job {
  readonly id: string;
  readonly waiting: boolean;
  readonly icon: Icon;
  readonly tone: string;
  readonly title: string;
  readonly why: string;
  readonly action: string;
  readonly link: typeof lateLink | typeof invoiceLink | typeof challanLink | typeof mismatchLink;
}

/** The kinds of job, most pressing first; Home shows the ones that wait. */
const jobsOf = (s: Summary): readonly Job[] => [
  {
    id: "late",
    waiting: s.overdueCount > 0,
    icon: Clock,
    tone: "text-error",
    title: `${count(s.overdueCount, "delivery is late", "deliveries are late")} on ${count(s.overduePoCount, "order", "orders")}`,
    why: "The due date has passed and the goods are not all sent.",
    action: "Check",
    link: lateLink,
  },
  {
    id: "invoice",
    waiting: s.uninvoicedDcCount > 0,
    icon: Invoice,
    tone: "text-accent",
    title: count(s.uninvoicedDcCount, "challan has no invoice", "challans have no invoice"),
    why: "The goods are sent but not billed yet.",
    action: "Make invoice",
    link: invoiceLink,
  },
  {
    id: "challan",
    waiting: s.pendingDispatchValue > 0,
    icon: DeliveryChallan,
    tone: "text-accent",
    title: `Goods worth ${fmtMoneyCompact(s.pendingDispatchValue)} are left to send`,
    why: "Make a challan each time goods go out.",
    action: "Make challan",
    link: challanLink,
  },
  {
    id: "mismatch",
    waiting: s.openFlagCount > 0,
    icon: AlertTriangle,
    tone: "text-warning",
    title: count(s.openFlagCount, "mismatch to check", "mismatches to check"),
    why: "Some numbers on the papers do not agree.",
    action: "Check",
    link: mismatchLink,
  },
];

function JobRow({ job, first }: { readonly job: Job; readonly first: boolean }) {
  return (
    <li className="flex h-16 items-center gap-4 border-b border-border/50 px-4 last:border-b-0">
      <job.icon className={cn("size-5 shrink-0", job.tone)} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate role-field-value">{job.title}</p>
        <p className="truncate role-helper-text">{job.why}</p>
      </div>
      <Button asChild variant={first ? "default" : "outline"} className="w-36">
        <Link {...job.link} aria-label={`${job.action}: ${job.title}`}>
          {job.action}
        </Link>
      </Button>
    </li>
  );
}

function NothingWaiting() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
      <CheckCircle className="size-8 text-success" aria-hidden />
      <p className="role-section-title">Nothing is waiting</p>
      <p className="role-helper-text">New work shows here when an order comes in.</p>
      <Button asChild variant="outline">
        <Link to="/po/ingest-bhel">Get orders from BHEL</Link>
      </Button>
    </div>
  );
}

function WorkBody({ summary, error }: Readonly<WorkListProps>) {
  if (summary === undefined) {
    return (
      <div className="flex h-full items-center justify-center role-empty-text">
        {error ? (
          <p role="alert" className="text-error">
            Your work could not be read. {error.message}
          </p>
        ) : (
          <span role="status" className="inline-flex items-center gap-2">
            <Loading className="size-4 animate-spin" aria-hidden />
            Loading...
          </span>
        )}
      </div>
    );
  }
  const jobs = jobsOf(summary).filter((job) => job.waiting);
  if (jobs.length === 0) return <NothingWaiting />;
  return (
    <ul>
      {jobs.map((job, i) => (
        <JobRow key={job.id} job={job} first={i === 0} />
      ))}
    </ul>
  );
}

export interface WorkListProps {
  /** The figures for all time; undefined until they are read. */
  readonly summary: Summary | undefined;
  readonly error: Error | null;
}

/** The panel keeps room for every kind of job, so loading, an empty list or a finished job moves nothing (C8). */
export function WorkList(props: Readonly<WorkListProps>) {
  return (
    <section aria-labelledby="work" className="overflow-hidden rounded-md border border-border bg-surface">
      <h2 id="work" className="border-b border-border px-4 py-3 role-section-title">
        Work waiting for you
      </h2>
      <div className="h-64">
        <WorkBody {...props} />
      </div>
    </section>
  );
}
