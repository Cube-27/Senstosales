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
  tableQuery,
} from "../../common/index.ts";
import { ListHeaderActions } from "../doc-screens.tsx";
import type { InvoiceSearch } from "./search.ts";

type Row = RouteOutput<"invoice.list">["items"][number];

/** 882px of the 1080px a list has at 1366 wide, so every number and date is whole. */
function columns(busy: string | null, onDownload: (row: Row) => void): Column<Row>[] {
  return [
    {
      key: "number",
      header: "Invoice no.",
      width: "140px",
      sortable: true,
      title: (row) => `${row.number} (FY ${row.financialYear})`,
      render: (row) => (
        <Link to="/invoice/$id" params={{ id: row.id }} className="role-reference-link">
          {row.number}
        </Link>
      ),
    },
    {
      key: "invoiceDate",
      header: "Date",
      width: DATE_WIDTH,
      sortable: true,
      render: (row) => fmtDate(row.invoiceDate),
    },
    {
      key: "dc",
      header: "Challan no.",
      width: "120px",
      title: (row) => row.dc?.number ?? "Made without a challan",
      render: (row) =>
        row.dc ? (
          <Link to="/dc/$id" params={{ id: row.dc.id }} className="role-reference-link">
            {row.dc.number}
          </Link>
        ) : (
          <span className="role-helper-text">No challan</span>
        ),
    },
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
    qtyColumn<Row>("qty", "Quantity", (row) => row.qty, { sortable: true, width: "116px" }),
    {
      key: "total",
      header: "Value",
      width: "140px",
      align: "right",
      sortable: true,
      render: (row) => fmtMoney(row.total, { gemc: false }),
    },
    {
      key: "actions",
      header: "Excel file",
      width: "130px",
      align: "right",
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          className="h-7"
          aria-label={`Download invoice ${row.number}`}
          disabled={busy === row.id}
          onClick={() => onDownload(row)}
        >
          Download
        </Button>
      ),
    },
  ];
}

/** `/invoice` (SPEC-18 §2): find an invoice and download its Excel file. */
export function InvoiceList() {
  const list = useListSearch<InvoiceSearch>();
  const { search, setFilters } = list;
  const download = useDownload();
  const { page, pageSize, sort, dir, ...ranges } = search;
  const filters = rangeQuery(ranges);
  const rows = useQuery(apiQuery("invoice.list", { query: { page, pageSize, sort, dir, ...filters } }));
  const searchBox = useSearchText(search.q, (q) => setFilters({ q }));
  const cols = columns(
    download.busy,
    (row) =>
      void download.run(row.id, `Invoice ${row.number}`, () =>
        api.request("invoice.excel", { params: { id: row.id } }),
      ),
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Invoices"
        action={
          <ListHeaderActions
            downloading={download.busy === "export"}
            onDownload={() =>
              void download.run("export", "Invoice list", () =>
                api.request("invoice.export", { query: { sort, dir, ...filters } }),
              )
            }
            createTo="/invoice/create"
            createLabel="New invoice"
          />
        }
      />
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        <ListToolbar search={{ ...searchBox, placeholder: "Search by invoice or challan" }}>
          <ListFilters dateLabel="Invoice date" value={search} onChange={setFilters} />
        </ListToolbar>
        <DataTable
          embedded
          columns={cols}
          rows={rows.data?.items}
          {...tableQuery(rows)}
          emptyText={
            isFiltered(filters)
              ? "No invoice matches. Clear the search or the filters."
              : "No invoices yet. Press New invoice above to make one."
          }
          {...list.table}
        />
      </div>
    </div>
  );
}
