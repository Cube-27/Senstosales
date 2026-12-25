import type { RouteOutput } from "@senstosales/schemas";
import { fmtDate, fmtQty, fmtRate } from "@senstosales/schemas";

import { useClientPage } from "../../../hooks/useClientPage.ts";
import { type Column, DataTable, DATE_WIDTH } from "../../common/index.ts";

type Detail = RouteOutput<"po.detail">;
type Item = Detail["items"][number];
type Lot = Item["lots"][number];
type Row = { readonly item: Item; readonly lot: Lot | null };

/** A lot's entry-allow cell: the date, or the page's note in its place (INV-46). */
export const entryAllow = (lot: Pick<Lot, "entryAllowDate" | "entryAllowNote">): string =>
  lot.entryAllowDate === null ? (lot.entryAllowNote ?? "—") : fmtDate(lot.entryAllowDate);

/** The pixel columns take 692px, which leaves the note 388px of the 1080px at 1366 wide. */
const columns = (gemc: boolean): Column<Row>[] => [
  { key: "item", header: "Item", width: "64px", render: ({ item }) => item.poItemNo },
  { key: "unit", header: "Unit", width: "72px", render: ({ item }) => item.unit ?? "—" },
  {
    key: "rate",
    header: "Rate",
    width: "136px",
    align: "right",
    title: ({ item }) => fmtRate(item.rate, { gemc }),
    render: ({ item }) => fmtRate(item.rate, { gemc }),
  },
  { key: "lot", header: "Lot", width: "64px", align: "right", render: ({ lot }) => lot?.lotNo ?? "—" },
  {
    key: "delyQty",
    header: "Lot quantity",
    width: "120px",
    align: "right",
    render: ({ lot }) => (lot ? fmtQty(lot.delyQty) : "—"),
  },
  { key: "delyDate", header: "Due date", width: DATE_WIDTH, render: ({ lot }) => fmtDate(lot?.delyDate ?? null) },
  { key: "dest", header: "Destination", width: "120px", render: ({ lot }) => lot?.destCode ?? "—" },
  {
    key: "entry",
    header: "Entry allowed from",
    width: "auto",
    minWidth: 180,
    title: ({ lot }) => (lot ? entryAllow(lot) : ""),
    render: ({ lot }) => (lot ? entryAllow(lot) : "—"),
  },
];

/** Each item's rate and delivery lots (planning only, spec §3), one row per lot. */
export function PODetailLots({ detail }: { readonly detail: Detail }) {
  const paged = useClientPage(
    detail.items.flatMap((item): Row[] =>
      item.lots.length === 0 ? [{ item, lot: null }] : item.lots.map((lot) => ({ item, lot })),
    ),
  );
  return (
    <section aria-label="Rates and due dates" className="flex flex-col gap-2">
      <h2 className="role-section-title">Rates and due dates</h2>
      <DataTable fitRows columns={columns(detail.po.isGemc)} emptyText="No items" {...paged} />
    </section>
  );
}
