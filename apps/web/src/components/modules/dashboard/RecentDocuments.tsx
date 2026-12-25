// Home's latest orders, challans and invoices, each a link to its page.
import { fmtDate, type RouteOutput } from "@senstosales/schemas";
import { Link } from "@tanstack/react-router";

import { cn } from "../../../lib/cn.ts";
import { DOC } from "../documents.ts";

type Activity = RouteOutput<"dashboard.activity">[number];

const NAME: Record<Activity["type"], string> = { po: "Order", dc: "Challan", invoice: "Invoice" };

const RECENT = 4;
/** One row's height: every slot keeps it, filled or not, so loading moves nothing (C8). */
const SLOT = "h-12";

export interface RecentDocumentsProps {
  readonly items: readonly Activity[] | undefined;
  readonly error: Error | null;
}

/** What the first free slot says when there is nothing to list. */
function emptyText({ items, error }: RecentDocumentsProps): string | null {
  if (items?.length === 0) return "Nothing yet. Your first order will show here.";
  if (items === undefined && error) return "The recent documents could not be read. Open Home again.";
  return null;
}

export function RecentDocuments({ items, error }: Readonly<RecentDocumentsProps>) {
  const shown = items?.slice(0, RECENT) ?? [];
  const empty = emptyText({ items, error });
  return (
    <section
      aria-labelledby="recent"
      className="overflow-hidden rounded-md border border-border bg-surface lg:col-span-5"
    >
      <h2 id="recent" className="border-b border-border px-4 py-3 role-section-title">
        Recent documents
      </h2>
      {shown.map((item) => {
        const doc = DOC[item.type];
        return (
          <Link
            key={`${item.type}-${item.id}`}
            to={doc.page}
            params={{ id: item.id }}
            className={cn(
              SLOT,
              "flex items-center gap-3 border-b border-border/50 px-4 transition-colors last:border-b-0 hover:bg-surface-sunken",
            )}
          >
            <doc.icon className="size-4 shrink-0 text-muted" aria-hidden />
            <span className="min-w-0 flex-1 truncate role-field-value">
              {NAME[item.type]} {item.number}
            </span>
            <span className="shrink-0 role-helper-text">{item.date === null ? "No date" : fmtDate(item.date)}</span>
          </Link>
        );
      })}
      {Array.from({ length: RECENT - shown.length }, (_, i) =>
        i === 0 && empty !== null ? (
          <p key="empty" className={cn(SLOT, "flex items-center px-4 role-empty-text")}>
            {empty}
          </p>
        ) : (
          <div key={`filler-${i}`} aria-hidden="true" className={SLOT} />
        ),
      )}
    </section>
  );
}
