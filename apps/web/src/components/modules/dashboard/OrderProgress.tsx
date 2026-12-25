// Home's order progress: how much of the ordered quantity is sent, accepted and invoiced, as plain labelled bars.
import { fmtQty, type RouteOutput } from "@senstosales/schemas";

import { sharePct } from "./funnel.ts";

type Funnel = RouteOutput<"dashboard.summary">["funnel"];

const STAGES = [
  { key: "ordQty", title: "Ordered" },
  { key: "dspQty", title: "Sent" },
  { key: "rcdQty", title: "Accepted" },
  { key: "invoicedQty", title: "Invoiced" },
] as const;

export function OrderProgress({ funnel }: { readonly funnel: Funnel | undefined }) {
  return (
    <section
      aria-labelledby="progress"
      className="flex flex-col rounded-md border border-border bg-surface lg:col-span-7"
    >
      <h2 id="progress" className="border-b border-border px-4 py-3 role-section-title">
        From order to invoice
      </h2>
      <dl className="flex flex-1 flex-col justify-evenly px-4 py-2">
        {STAGES.map(({ key, title }) => {
          const share = funnel && sharePct(funnel[key], funnel.ordQty);
          return (
            <div key={key} className="flex h-9 items-center gap-3">
              <dt className="w-20 shrink-0 role-field-value">{title}</dt>
              <dd className="flex min-w-0 flex-1 items-center gap-3">
                <span className="h-3 min-w-0 flex-1 bg-surface-sunken" aria-hidden>
                  <span className="block h-full bg-primary" style={{ width: `${share?.width ?? 0}%` }} />
                </span>
                <span className="w-28 shrink-0 text-right role-reference-number">
                  {funnel ? fmtQty(funnel[key]) : "—"}
                </span>
                {/* Ordered is the whole, so its share stays empty; the slot is kept. */}
                <span className="w-14 shrink-0 text-right role-helper-text">
                  {key === "ordQty" ? "" : (share?.text ?? "")}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="border-t border-border px-4 py-3 role-field-value">
        Left to send: {funnel ? fmtQty(funnel.pendingQty) : "—"}
      </p>
    </section>
  );
}
