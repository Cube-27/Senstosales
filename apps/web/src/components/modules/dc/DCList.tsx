import type { RouteOutput } from "@senstosales/schemas";
import { fmtDate, fmtMoney } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { isFiltered, useListSearch } from "../../../hooks/useListSearch.ts";
import { useSearchText } from "../../../hooks/useSearchText.ts";
import { api, apiQuery } from "../../../lib/api.ts";
import { useDownload } from "../../../lib/download.ts";
import { rangeQuery } from "../../../lib/search.ts";
import {
  Button,
  type Column,
  DataTable,
  DATE_WIDTH,
  ListFilters,
  ListToolbar,
  PageHeader,
  qtyColumn,
  StatusBadge,
  tableQuery,
} from "../../common/index.ts";
import { ListHeaderActions } from "../doc-screens.tsx";
import { MismatchTag } from "../document-parts.tsx";
import type { DcSearch } from "./search.ts";

type Row = RouteOutput<"dc.list">["items"][number];

/** 1070px of the 1080px a list has at 1366 wide, so every number, date and status is whole. */
const COLUMNS: readonly Column<Row>[] = [
  {
    key: "number",
    header: "Challan no.",
    width: "130px",
    sortable: true,
    title: (row) => `${row.number} (FY ${row.financialYear})`,
    render: (row) => (
      <Link to="/dc/$id" params={{ id: row.id }} className="role-reference-link">
        {row.number}
      </Link>
    ),
  },
  { key: "dcDate", header: "Date", width: DATE_WIDTH, sortable: true, render: (row) => fmtDate(row.dcDate) },
  {
    key: "poNumber",
    header: "Order no.",
    width: "120px",
    sortable: true,
    title: (row) => row.poNumber,
    render: (row) => (
      <Link to="/po/$id" params={{ id: row.poId }} className="role-reference-link">
        {row.poNumber}
      </Link>
    ),
  },
  qtyColumn<Row>("dspQty", "Sent", (row) => row.dspQty, { sortable: true, width: "116px" }),
  qtyColumn<Row>("rcdQty", "Received", (row) => row.rcdQty, { sortable: true, width: "116px" }),
  {
    key: "value",
    header: "Value",
    width: "140px",
    align: "right",
    sortable: true,
    render: (row) => fmtMoney(row.value, { gemc: false }),
  },
  {
    key: "status",
    header: "Status",
    width: "188px",
    render: (row) => (
      <span className="inline-flex items-center gap-1.5">
        <StatusBadge status={row.invoice ? "success" : "warning"} size="sm">
          {row.invoice ? "Invoiced" : "To invoice"}
        </StatusBadge>
        <MismatchTag count={row.openFlagCount} />
      </span>
    ),
  },
  {
    key: "actions",
    header: "Next step",
    width: "144px",
    align: "right",
    // One invoice per challan (INV-28).
    render: (row) =>
      row.invoice === null && (
        <Button variant="outline" size="sm" className="h-7" asChild>
          <Link to="/invoice/create" search={{ dc: row.id }} aria-label={`Make invoice for challan ${row.number}`}>
            Make invoice
          </Link>
        </Button>
      ),
  },
];

/** `/dc` (SPEC-18 §2): find a challan, see if it is invoiced, and make its invoice. Its Excel is on its page. */
export function DCList() {
  const list = useListSearch<DcSearch>();
  const { search, setFilters } = list;
  const download = useDownload();
  const { page, pageSize, sort, dir, ...ranges } = search;
  const filters = rangeQuery(ranges);
  const rows = useQuery(apiQuery("dc.list", { query: { page, pageSize, sort, dir, ...filters } }));
  const searchBox = useSearchText(search.q, (q) => setFilters({ q }));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Delivery challans"
        action={
          <ListHeaderActions
            downloading={download.busy === "export"}
            onDownload={() =>
              void download.run("export", "Challan list", () =>
                api.request("dc.export", { query: { sort, dir, ...filters } }),
              )
            }
            createTo="/dc/create"
            createLabel="New challan"
          />
        }
      />
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        <ListToolbar search={{ ...searchBox, placeholder: "Search by challan, supplier or order" }}>
          <ListFilters dateLabel="Challan date" value={search} onChange={setFilters} />
        </ListToolbar>
        <DataTable
          embedded
          columns={COLUMNS}
          rows={rows.data?.items}
          {...tableQuery(rows)}
          emptyText={
            isFiltered(filters)
              ? "No challan matches. Clear the search or the filters."
              : "No challans yet. Press New challan above to make one."
          }
          rowHighlight={(row) => row.openFlagCount > 0}
          {...list.table}
        />
      </div>
    </div>
  );
}
