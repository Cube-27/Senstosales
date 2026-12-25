import { srvLineShown, srvTotals } from "@senstosales/domain";
import type { RouteOutput } from "@senstosales/schemas";
import { fmtDate, fmtMoney, fmtQty, fmtRate } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useMemo } from "react";

import { useClientPage } from "../../../hooks/useClientPage.ts";
import { apiQuery } from "../../../lib/api.ts";
import {
  type Column,
  DataTable,
  InfoField,
  MaterialCell,
  materialTitle,
  PageHeader,
  qtyColumn,
  QueryState,
} from "../../common/index.ts";
import { DeleteDocument, ItemsHeading, MismatchTag } from "../document-parts.tsx";
import { mismatchName } from "../deviations/issue.ts";
import { PoRef } from "./SRVList.tsx";

type Detail = RouteOutput<"srv.detail">;
type SrvItem = Detail["items"][number];
type PoItem = RouteOutput<"po.detail">["items"][number];
type Flag = Detail["flags"][number];
type Row = SrvItem & { readonly shown: ReturnType<typeof srvLineShown>; readonly poItem: PoItem | null };

const NO_FLAGS: readonly Flag[] = [];

const ITEM: Column<Row> = { key: "poItem", header: "Item", width: "64px", render: (r) => r.poItemNo };
const LOT: Column<Row> = { key: "lot", header: "Lot", width: "56px", render: (r) => r.lotNo || "—" };

const qty = (key: string, header: string, value: Parameters<typeof qtyColumn<Row>>[2]) =>
  qtyColumn<Row>(key, header, value, { width: "104px" });

/** The pixel columns take 802px, which leaves the material 278px of the 1080px at 1366 wide. */
function columns(flagsOf: (id: string) => readonly Flag[]): Column<Row>[] {
  return [
    ITEM,
    LOT,
    {
      key: "material",
      header: "Material",
      width: "auto",
      minWidth: 200,
      title: (r) => materialTitle(r.materialCode, r.poItem?.description),
      render: (r) => <MaterialCell code={r.materialCode} description={r.poItem?.description} />,
    },
    // The SRV's own UNIT as printed; a row stored without one shows the PO item's.
    { key: "unit", header: "Unit", width: "64px", render: (r) => r.unit ?? r.poItem?.unit ?? "—" },
    qty("ordQty", "Ordered", (r) => r.ordQty),
    {
      key: "dspQty",
      header: "Sent",
      width: "104px",
      align: "right",
      title: () => "Sent so far for this order item",
      render: (r) => (r.poItem ? fmtQty(r.poItem.dspQty) : "—"),
    },
    // RECVD QTY as the SRV printed it: an empty cell stays empty, though received counts the accepted for it.
    qty("rcdQty", "Received", (r) => r.rawRcdQty),
    qty("acceptedQty", "Accepted", (r) => r.shown.acceptedQty),
    qty("rejQty", "Rejected", (r) => r.shown.rejQty),
    {
      key: "flags",
      header: "Check",
      width: "98px",
      render: (r) => {
        const flags = flagsOf(r.id);
        return <MismatchTag count={flags.length} title={flags.map((f) => mismatchName(f.type)).join(", ")} />;
      },
    },
  ];
}

const lineColumns = (gemc: boolean): Column<Row>[] => [
  ITEM,
  LOT,
  { key: "srvItemNo", header: "Receipt line", width: "110px", render: (r) => r.srvItemNo },
  { key: "rev", header: "Revision", width: "100px", render: (r) => r.revNo ?? "—" },
  {
    key: "rate",
    header: "Rate on order",
    width: "140px",
    align: "right",
    title: (r) => (r.poItem ? fmtRate(r.poItem.rate, { gemc }) : ""),
    render: (r) => (r.poItem ? fmtRate(r.poItem.rate, { gemc }) : "—"),
  },
];

/** A challan or invoice number as the SRV printed it, a link when it resolved to our document (INV-38). */
function docNumber(number: string | null, to: "/dc/$id" | "/invoice/$id", id: string | null): ReactNode {
  if (number === null || id === null) return number;
  return (
    <Link to={to} params={{ id }} className="role-field-value-link">
      {number}
    </Link>
  );
}

/** The receipt's own fields; the per-line ones are the first item's, as legacy showed them. Empty ones are left out. */
function ReceiptDetails({ srv, first }: { readonly srv: Detail["srv"]; readonly first: SrvItem | undefined }) {
  const date = (d: SrvItem["challanDate"] | undefined) => (d ? fmtDate(d) : null);
  const fields: readonly (readonly [string, ReactNode])[] = [
    ["Receipt no.", srv.srvNumber],
    ["Receipt date", fmtDate(srv.srvDate)],
    ["Division", first?.division],
    ["Challan no.", first && docNumber(first.challanNo, "/dc/$id", first.resolvedDcId)],
    ["Challan date", date(first?.challanDate)],
    ["Invoice no.", first && docNumber(first.invoiceNo, "/invoice/$id", first.resolvedInvoiceId)],
    ["Invoice date", date(first?.invoiceDate)],
    ["CNote no.", first?.cnoteNo],
    ["CNote date", date(first?.cnoteDate)],
    ["Finance date", date(first?.financeDate)],
    ["PMIR no.", first?.pmirNo],
  ];
  return (
    <section aria-label="Receipt details" className="flex flex-col gap-2">
      <h2 className="role-section-title">Receipt details</h2>
      <div className="grid grid-cols-3 gap-x-6 gap-y-4 rounded-md border border-border bg-surface p-4 lg:grid-cols-4">
        {fields.map(([label, value]) => value && <InfoField key={label} label={label} value={value} />)}
      </div>
    </section>
  );
}

/** The SRV's lines with their PO items, totals and flags, paged on the client. */
function SRVView({ detail, po }: { readonly detail: Detail; readonly po: RouteOutput<"po.detail"> | undefined }) {
  const { srv, items, flags } = detail;
  const { rows, totals, flagsOf } = useMemo(() => {
    const poItems = new Map((po?.items ?? []).map((i) => [i.id, i]));
    const lines: Row[] = items.map((item) => ({
      ...item,
      shown: srvLineShown(item),
      poItem: (item.poItemId !== null && poItems.get(item.poItemId)) || null,
    }));
    const byItem = new Map<string, Flag[]>();
    for (const flag of flags) byItem.set(flag.scopeId, [...(byItem.get(flag.scopeId) ?? []), flag]);
    return {
      rows: lines,
      totals: srvTotals(lines),
      flagsOf: (itemId: string) => byItem.get(itemId) ?? NO_FLAGS,
    };
  }, [items, flags, po]);
  const gemc = po?.po.isGemc ?? false;
  const cols = useMemo(() => columns(flagsOf), [flagsOf]);
  const lineCols = useMemo(() => lineColumns(gemc), [gemc]);
  const paged = useClientPage(rows);
  const pagedLines = useClientPage(rows);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Store receipt ${srv.srvNumber}`}
        backTo="/srv"
        subtitle={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{fmtDate(srv.srvDate)}</span>
            <span className="inline-flex items-center gap-1">
              Order <PoRef poId={srv.poId} poNumber={srv.poNumber} />
            </span>
            <span>
              {items.length} item{items.length === 1 ? "" : "s"}
            </span>
            <span>Value {po ? fmtMoney(totals.value, { gemc: false }) : "—"}</span>
          </span>
        }
      />
      <section aria-label="Items" className="flex flex-col gap-2">
        <ItemsHeading
          title="Items"
          totals={[
            ["Ordered", totals.ordQty],
            ["Received", totals.rcdQty],
            ["Accepted", totals.acceptedQty],
            ["Rejected", totals.rejQty],
          ]}
        />
        <DataTable
          fitRows
          columns={cols}
          emptyText="No items"
          rowHighlight={(r) => flagsOf(r.id).length > 0}
          {...paged}
        />
      </section>
      <ReceiptDetails srv={srv} first={items[0]} />
      <section aria-label="Lines and rates" className="flex flex-col gap-2">
        <h2 className="role-section-title">Lines and rates</h2>
        <DataTable fitRows columns={lineCols} emptyText="No items" {...pagedLines} />
      </section>
      <DeleteDocument
        kind="store receipt"
        id={srv.id}
        number={srv.srvNumber}
        warning="The store receipt and all its items will be deleted. You cannot undo this."
      />
    </div>
  );
}

/** `/srv/:id` (SPEC-16 §2): the SRV's items with the PO item's material, its details, and its flagged items. */
export function SRVDetail({ id }: { readonly id: string }) {
  const detail = useQuery(apiQuery("srv.detail", { params: { id } }));
  const poId = detail.data?.srv.poId ?? null;
  const po = useQuery({ ...apiQuery("po.detail", { params: { id: poId ?? "" } }), enabled: poId !== null });
  if (!detail.data) return <QueryState error={detail.error} />;
  return <SRVView detail={detail.data} po={po.data} />;
}
