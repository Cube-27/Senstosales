// The three reports' columns on screen, in plain words. Items left to send and Ordered and received carry the PO and
// PO item that selection and export-selected use; Sent goods has one row per challan line. The workbooks have their
// own layouts (`packages/documents`) and more columns.
import { fmtDate, fmtQty, type RouteOutput } from "@senstosales/schemas";
import { Link } from "@tanstack/react-router";

import { cn } from "../../../lib/cn.ts";
import { type Column, DATE_WIDTH, qtyColumn } from "../../common/index.ts";

export type PendingRow = RouteOutput<"reports.pending">["items"][number];
export type ReconciliationRow = RouteOutput<"reports.reconciliation">["items"][number];
export type DispatchRow = RouteOutput<"reports.dispatch">["items"][number];
type Doc = PendingRow["dcs"][number];

const QTY_WIDTH = "100px";

/** The order's number, whole: BHEL's have up to 10 digits. */
const orderColumn = <R extends { readonly poId: string; readonly poNumber: string }>(sortable: boolean): Column<R> => ({
  key: "poNumber",
  header: "Order",
  width: "116px",
  sortable,
  title: (r) => r.poNumber,
  render: (r) => (
    <Link to="/po/$id" params={{ id: r.poId }} className="role-reference-link">
      {r.poNumber}
    </Link>
  ),
});

const materialColumn = <R,>(sortable: boolean): Column<R> => ({
  key: "description",
  header: "Item",
  width: "auto",
  // Every report fits beside the menu at 1280 wide; only names are cut.
  minWidth: 136,
  sortable,
});

/** ` +2 more` after the first of several, so no number is ever cut; the cell's title lists them all. */
const more = (count: number): string => (count > 1 ? ` +${count - 1} more` : "");

function FirstDoc({ docs, to }: { readonly docs: readonly Doc[]; readonly to: "/dc/$id" | "/invoice/$id" }) {
  const [first] = docs;
  if (first === undefined) return "—";
  return (
    <>
      <Link to={to} params={{ id: first.id }} className="role-reference-link">
        {first.number}
      </Link>
      {more(docs.length)}
    </>
  );
}

const numbers = (docs: readonly Doc[]) => docs.map((d) => d.number).join(", ");

export const PENDING_COLUMNS: Column<PendingRow>[] = [
  orderColumn<PendingRow>(true),
  materialColumn<PendingRow>(true),
  qtyColumn<PendingRow>("ordQty", "Ordered", (r) => r.ordQty, { sortable: true, width: QTY_WIDTH }),
  qtyColumn<PendingRow>("dspQty", "Sent", (r) => r.dspQty, { sortable: true, width: QTY_WIDTH }),
  {
    key: "dcs",
    header: "Challan",
    width: "152px",
    title: (r) => numbers(r.dcs),
    render: (r) => <FirstDoc docs={r.dcs} to="/dc/$id" />,
  },
  {
    key: "invoices",
    header: "Invoice",
    width: "152px",
    title: (r) => numbers(r.invoices),
    render: (r) => <FirstDoc docs={r.invoices} to="/invoice/$id" />,
  },
  {
    key: "gemcNumbers",
    header: "GEMC No.",
    // One 15-digit GEMC number and the count of the others.
    width: "200px",
    title: (r) => r.gemcNumbers.join(", "),
    render: (r) => (r.gemcNumbers[0] === undefined ? "—" : r.gemcNumbers[0] + more(r.gemcNumbers.length)),
  },
];

export const RECONCILIATION_COLUMNS: Column<ReconciliationRow>[] = [
  orderColumn<ReconciliationRow>(true),
  materialColumn<ReconciliationRow>(true),
  qtyColumn<ReconciliationRow>("ordQty", "Ordered", (r) => r.ordQty, { sortable: true, width: QTY_WIDTH }),
  qtyColumn<ReconciliationRow>("dspQty", "Sent", (r) => r.dspQty, { sortable: true, width: QTY_WIDTH }),
  // An order item has no accepted quantity of its own (INV-09); the workbook keeps its own heading.
  qtyColumn<ReconciliationRow>("rcdQty", "Received", (r) => r.rcdQty, { sortable: true, width: QTY_WIDTH }),
  {
    key: "rejQty",
    header: "Rejected",
    width: QTY_WIDTH,
    align: "right",
    sortable: true,
    render: (r) => <span className={cn("tabular-nums", r.rejQty > 0 && "text-error")}>{fmtQty(r.rejQty)}</span>,
  },
  qtyColumn<ReconciliationRow>("balanceQty", "Left to send", (r) => r.balanceQty, { width: "108px" }),
];

const dash = (text: string | null) => text ?? "—";

export const DISPATCH_COLUMNS: Column<DispatchRow>[] = [
  { key: "dcDate", header: "Sent on", width: DATE_WIDTH, render: (r) => fmtDate(r.dcDate) },
  {
    key: "dcNumber",
    header: "Challan",
    width: "120px",
    title: (r) => r.dcNumber,
    render: (r) => (
      <Link to="/dc/$id" params={{ id: r.dcId }} className="role-reference-link">
        {r.dcNumber}
      </Link>
    ),
  },
  orderColumn<DispatchRow>(false),
  materialColumn<DispatchRow>(false),
  {
    key: "dspQty",
    header: "Sent",
    width: "128px",
    align: "right",
    render: (r) => <span className="tabular-nums">{`${fmtQty(r.dspQty)} ${r.unit ?? ""}`.trim()}</span>,
  },
  { key: "packets", header: "Packets", width: "80px", align: "right", render: (r) => r.packets },
  { key: "invoiceNumber", header: "Invoice", width: "120px", render: (r) => dash(r.invoiceNumber) },
  // The department the challan went to, as the owner's summaries fill the column.
  { key: "departmentNo", header: "Department", width: "120px", render: (r) => dash(r.departmentNo) },
];
