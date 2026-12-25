import type { RouteOutput } from "@senstosales/schemas";
import { useMemo } from "react";

import { useClientPage } from "../../../hooks/useClientPage.ts";
import { type Column, DataTable, MaterialCell, materialTitle, qtyColumn } from "../../common/index.ts";
import { ItemsHeading, MismatchTag } from "../document-parts.tsx";
import { mismatchName } from "../deviations/issue.ts";
import { ManualQtyCell } from "./ManualQtyCell.tsx";
import { StatusCell } from "./status.tsx";

type Detail = RouteOutput<"po.detail">;
type Item = Detail["items"][number];
type Flag = Detail["flags"][number];

const NO_FLAGS: readonly Flag[] = [];

const qty = (key: "ordQty" | "balanceQty" | "rcdQty" | "rejQty", header: string) =>
  qtyColumn<Item>(key, header, (item) => item[key], { width: "108px" });

/** The pixel columns take 854px, which leaves the material 226px of the 1080px at 1366 wide. */
function columns(poId: string, flagsOf: (id: string) => readonly Flag[]): Column<Item>[] {
  return [
    { key: "poItemNo", header: "Item", width: "64px", render: (item) => item.poItemNo },
    {
      key: "material",
      header: "Material",
      width: "auto",
      minWidth: 200,
      title: (item) => materialTitle(item.materialCode, item.description, item.drawingNo),
      render: (item) => <MaterialCell code={item.materialCode} description={item.description} />,
    },
    qty("ordQty", "Ordered"),
    {
      key: "dspQty",
      header: "Sent",
      width: "170px",
      align: "right",
      render: (item) => <ManualQtyCell poId={poId} item={item} />,
    },
    qty("balanceQty", "Left to send"),
    // An order item has no accepted quantity of its own: the old "Accepted" column repeated Received (INV-09).
    qty("rcdQty", "Received"),
    qty("rejQty", "Rejected"),
    {
      key: "status",
      header: "Status",
      width: "188px",
      render: (item) => {
        const flags = flagsOf(item.id);
        return (
          <span className="inline-flex items-center gap-1.5">
            <StatusCell status={item.status} />
            <MismatchTag count={flags.length} title={flags.map((f) => mismatchName(f.type)).join(", ")} />
          </span>
        );
      },
    },
  ];
}

/**
 * The order's items (SPEC-16 §2), leading with quantities (INV-65): Cancelled for amended-out items (INV-63), flagged
 * items highlighted (INV-57, INV-60), paged on the client in the shared table (C8).
 */
export function PODetailItems({ detail }: { readonly detail: Detail }) {
  const flagsOf = useMemo(() => {
    const byItem = new Map<string, Flag[]>();
    for (const f of detail.flags) {
      if (f.scopeType === "po_item") byItem.set(f.scopeId, [...(byItem.get(f.scopeId) ?? []), f]);
    }
    return (id: string) => byItem.get(id) ?? NO_FLAGS;
  }, [detail.flags]);
  const { id: poId, ordQty, dspQty, balanceQty, rcdQty, rejQty } = detail.po;
  const cols = useMemo(() => columns(poId, flagsOf), [poId, flagsOf]);
  const paged = useClientPage(detail.items);
  return (
    <section aria-label="Items" className="flex flex-col gap-2">
      <ItemsHeading
        title="Items"
        totals={[
          ["Ordered", ordQty],
          ["Sent", dspQty],
          ["Left to send", balanceQty],
          ["Received", rcdQty],
          ["Rejected", rejQty],
        ]}
      />
      <DataTable
        fitRows
        columns={cols}
        emptyText="No items"
        rowHighlight={(item) => flagsOf(item.id).length > 0}
        {...paged}
      />
    </section>
  );
}
