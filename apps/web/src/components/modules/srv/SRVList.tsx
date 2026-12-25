import type { RouteOutput } from "@senstosales/schemas";
import { fmtCount, fmtDate, fmtMoney, fmtQty } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { isFiltered, useListSearch } from "../../../hooks/useListSearch.ts";
import { useSearchText } from "../../../hooks/useSearchText.ts";
import { apiQuery, useInvalidate } from "../../../lib/api.ts";
import { Loading, Upload } from "../../../lib/icons.ts";
import { rangeQuery } from "../../../lib/search.ts";
import { pickHtmlPages, uploadHtml } from "../../../lib/upload.ts";
import {
  Badge,
  Button,
  ButtonGroup,
  type Column,
  DataTable,
  DATE_WIDTH,
  FileUploadModal,
  ListFilters,
  ListToolbar,
  PageHeader,
  Popover,
  PopoverContent,
  PopoverTrigger,
  qtyColumn,
  startUpload,
  tableQuery,
  type UploadRun,
} from "../../common/index.ts";
import { poSort, type SrvSearch, srvSort } from "./search.ts";

type SrvRow = RouteOutput<"srv.list">["items"][number];
type PoRow = RouteOutput<"srv.byPo">["items"][number];
type Totals = Pick<SrvRow, "ordQty" | "rcdQty" | "acceptedQty" | "rejQty" | "value">;
type QtyKey = "ordQty" | "rcdQty" | "acceptedQty" | "rejQty";

/** The order a receipt names: a link when the order is in the app, else "Order not found" (INV-40). */
export function PoRef({ poId, poNumber }: { readonly poId: string | null; readonly poNumber: string }) {
  if (poId === null) {
    return (
      <span className="inline-flex items-center gap-1.5" title={`Order ${poNumber} is not in the app yet`}>
        <span className="role-table-cell">{poNumber}</span>
        <Badge color="warning" size="sm">
          Order not found
        </Badge>
      </span>
    );
  }
  return (
    <Link to="/po/$id" params={{ id: poId }} className="role-reference-link">
      {poNumber}
    </Link>
  );
}

const poColumn = <R extends Pick<SrvRow, "poId" | "poNumber">>(): Column<R> => ({
  key: "poNumber",
  header: "Order no.",
  width: "232px",
  sortable: true,
  title: (r) => r.poNumber,
  render: (r) => <PoRef poId={r.poId} poNumber={r.poNumber} />,
});

const qty = <R extends Totals>(key: QtyKey, header: string) =>
  qtyColumn<R>(key, header, (row) => row[key], { sortable: true, width: "116px" });

const valueColumn = <R extends Totals>(): Column<R> => ({
  key: "value",
  header: "Value",
  width: "136px",
  align: "right",
  sortable: true,
  render: (row) => fmtMoney(row.value, { gemc: false }),
});

const srvLink = (row: Pick<SrvRow, "id" | "srvNumber">) => (
  <Link to="/srv/$id" params={{ id: row.id }} className="role-reference-link">
    {row.srvNumber}
  </Link>
);

const HEADS = ["Receipt no.", "Date", "Ordered", "Received", "Accepted", "Rejected", "Value"];

/** One order's receipts, under the same headings as the list. */
function SrvRows({ rows }: { readonly rows: readonly SrvRow[] }) {
  return (
    <table className="w-full table-fixed border-collapse">
      <thead className="sticky top-0 bg-sheet-head">
        <tr className="h-9">
          {HEADS.map((head, i) => (
            <th key={head} scope="col" className={`px-3 role-table-header ${i < 2 ? "text-left" : "text-right"}`}>
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((srv) => (
          <tr key={srv.id} className="h-9 border-b border-border/40">
            <td className="px-3">{srvLink(srv)}</td>
            <td className="px-3 role-table-cell">{fmtDate(srv.srvDate)}</td>
            {(["ordQty", "rcdQty", "acceptedQty", "rejQty"] as const).map((key) => (
              <td key={key} className="px-3 text-right role-table-cell">
                {fmtQty(srv[key])}
              </td>
            ))}
            <td className="px-3 text-right role-table-cell">{fmtMoney(srv.value, { gemc: false })}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** An order's receipts in a popover over the row, so opening it moves nothing (C8). */
function PoSrvs({ row, search }: { readonly row: PoRow; readonly search: SrvSearch }) {
  const [open, setOpen] = useState(false);
  const query = {
    ...rangeQuery(search),
    poNumber: row.poNumber,
    pageSize: 100 as const,
    sort: "srvDate" as const,
    dir: "desc" as const,
  };
  const srvs = useQuery({ ...apiQuery("srv.list", { query }), enabled: open });
  let body = <SrvRows rows={srvs.data?.items ?? []} />;
  if (srvs.isPending) {
    body = (
      <div role="status" className="flex h-full items-center justify-center gap-2 role-helper-text">
        <Loading className="size-4 animate-spin" aria-hidden />
        Loading...
      </div>
    );
  } else if (srvs.isError) {
    body = (
      <p role="alert" className="p-4 role-helper-text text-error">
        {srvs.error.message}
      </p>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-7" aria-label={`Show receipts for order ${row.poNumber}`}>
          Show {fmtCount(row.srvCount)}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[52rem] p-0">
        <div className="border-b border-border px-3 py-2">
          <span className="role-section-title">Receipts for order {row.poNumber}</span>
        </div>
        <div className="h-64 overflow-y-auto">{body}</div>
      </PopoverContent>
    </Popover>
  );
}

/** 962px of the 1080px a list has at 1366 wide, so every number and date is whole. */
const SRV_COLUMNS: readonly Column<SrvRow>[] = [
  {
    key: "srvNumber",
    header: "Receipt no.",
    width: "130px",
    sortable: true,
    title: (r) => r.srvNumber,
    render: srvLink,
  },
  { key: "srvDate", header: "Date", width: DATE_WIDTH, sortable: true, render: (r) => fmtDate(r.srvDate) },
  poColumn(),
  qty("rcdQty", "Received"),
  qty("acceptedQty", "Accepted"),
  qty("rejQty", "Rejected"),
  valueColumn(),
];

/** 1064px of the 1080px. */
const poColumns = (search: SrvSearch): Column<PoRow>[] => [
  poColumn(),
  {
    key: "latestSrvDate",
    header: "Last receipt",
    width: DATE_WIDTH,
    sortable: true,
    render: (r) => fmtDate(r.latestSrvDate),
  },
  qty("ordQty", "Ordered"),
  qty("rcdQty", "Received"),
  qty("acceptedQty", "Accepted"),
  qty("rejQty", "Rejected"),
  valueColumn(),
  {
    key: "srvCount",
    header: "Receipts",
    width: "116px",
    align: "right",
    sortable: true,
    render: (r) => <PoSrvs row={r} search={search} />,
  },
];

const VIEWS = [
  { id: "srv", label: "All receipts" },
  { id: "po", label: "By order" },
] as const;

/** `/srv` (SPEC-16 §2): the store receipts, one by one or by order, and upload. Delete is on a receipt's page. */
export function SRVList() {
  const list = useListSearch<SrvSearch>();
  const { search, setFilters } = list;
  const byPo = search.view === "po";
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const paging = { page: search.page, pageSize: search.pageSize, dir: search.dir };
  const ranges = rangeQuery(search);
  const srvRows = useQuery({
    ...apiQuery("srv.list", { query: { ...paging, ...ranges, sort: srvSort(search.sort) } }),
    enabled: !byPo,
  });
  const poRows = useQuery({
    ...apiQuery("srv.byPo", { query: { ...paging, ...ranges, sort: poSort(search.sort) } }),
    enabled: byPo,
  });
  const searchBox = useSearchText(search.q, (q) => setFilters({ q }));
  const [upload, setUpload] = useState<UploadRun | null>(null);
  const byPoCols = useMemo(() => poColumns(search), [search]);

  const showView = (view: "po" | undefined) =>
    void navigate({ to: "/srv", search: (prev) => ({ ...prev, view, sort: undefined, page: 1 }), replace: true });

  const pick = async () => {
    const picked = await pickHtmlPages();
    if (picked?.length) setUpload(startUpload(picked, (file) => uploadHtml("srv.upload", file)));
  };

  const table = {
    ...list.table,
    ...tableQuery(byPo ? poRows : srvRows),
    embedded: true,
    emptyText: isFiltered(ranges)
      ? "No store receipt matches. Clear the search or the filters."
      : "No store receipts yet. Press Upload above to add them.",
  };
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Store receipts (SRV)"
        action={
          <Button size="sm" onClick={() => void pick()}>
            <Upload aria-hidden />
            Upload
          </Button>
        }
      />
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        <ListToolbar search={{ ...searchBox, placeholder: "Search by receipt or order" }}>
          <ButtonGroup
            label="View"
            options={VIEWS}
            value={byPo ? "po" : "srv"}
            onChange={(id) => (id === "po") !== byPo && showView(id === "po" ? "po" : undefined)}
          />
          <ListFilters dateLabel="Receipt date" value={search} onChange={setFilters} />
        </ListToolbar>
        {byPo ? (
          <DataTable columns={byPoCols} rows={poRows.data?.items} {...table} />
        ) : (
          <DataTable columns={SRV_COLUMNS} rows={srvRows.data?.items} {...table} />
        )}
      </div>
      <FileUploadModal
        run={upload}
        title="Add store receipts"
        onClose={() => {
          setUpload(null);
          void invalidate("srv", "po");
        }}
      />
    </div>
  );
}
