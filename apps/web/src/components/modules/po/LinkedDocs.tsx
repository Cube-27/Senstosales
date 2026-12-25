import type { RouteOutput } from "@senstosales/schemas";
import { fmtCount, fmtDate } from "@senstosales/schemas";
import { Link } from "@tanstack/react-router";

type Linked = RouteOutput<"po.detail">["linked"];

const KINDS = [
  { key: "dcs", label: "Challans", to: "/dc/$id", none: "No challan yet" },
  { key: "invoices", label: "Invoices", to: "/invoice/$id", none: "No invoice yet" },
  { key: "srvs", label: "Store receipts", to: "/srv/$id", none: "No store receipt yet" },
] as const satisfies readonly { key: keyof Linked; label: string; to: string; none: string }[];

/** The order's challans, invoices and store receipts (INV-73), each a link to its page. A long list scrolls. */
export function LinkedDocs({ linked }: { readonly linked: Linked }) {
  return (
    <section aria-label="Documents for this order" className="flex flex-col gap-2">
      <h2 className="role-section-title">Documents for this order</h2>
      <div className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-surface">
        {KINDS.map(({ key, label, to, none }) => (
          <div key={key} className="min-w-0 p-3">
            <h3 className="mb-1 role-field-label">
              {label} ({fmtCount(linked[key].length)})
            </h3>
            {linked[key].length === 0 ? (
              <p className="role-empty-text">{none}</p>
            ) : (
              <ul className="max-h-40 overflow-y-auto">
                {linked[key].map((doc) => (
                  <li key={doc.id} className="flex items-baseline justify-between gap-3 py-1">
                    <Link to={to} params={{ id: doc.id }} className="min-w-0 break-all role-reference-link">
                      {doc.number}
                    </Link>
                    <span className="shrink-0 role-table-cell">{fmtDate(doc.date)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
