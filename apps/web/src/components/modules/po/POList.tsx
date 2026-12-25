import type { RouteOutput } from "@senstosales/schemas";
import { fmtDate } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { isFiltered, useListSearch } from "../../../hooks/useListSearch.ts";
import { useSearchText } from "../../../hooks/useSearchText.ts";
import { apiQuery, useInvalidate } from "../../../lib/api.ts";
import { FolderOpen, Monitor, Plus, Upload } from "../../../lib/icons.ts";
import { rangeQuery } from "../../../lib/search.ts";
import { pickHtmlPages, uploadHtml } from "../../../lib/upload.ts";
import {
  Button,
  ButtonGroup,
  type Column,
  DataTable,
  DATE_WIDTH,
  FileUploadModal,
  FolderImport,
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
import { MismatchTag } from "../document-parts.tsx";
import type { PoSearch } from "./search.ts";
import { StatusCell } from "./status.tsx";

type Row = RouteOutput<"po.list">["items"][number];

/** One status at a time; a second click on the chosen one goes back to All. */
const STATUS_FILTERS = [
  { id: "all", label: "All" },
  { id: "Pending", label: "Pending" },
  { id: "Delivered", label: "Delivered" },
  { id: "Closed", label: "Closed" },
] as const;

const qty = (key: "ordQty" | "dspQty" | "balanceQty" | "rcdQty", header: string, sortable = true) =>
  qtyColumn<Row>(key, header, (row) => row[key], { sortable, width: "116px" });

/** The API's list filters from the URL's search, without its paging and sort. */
const filtersOf = ({ status, gemc, ...ranges }: Omit<PoSearch, "page" | "pageSize" | "sort" | "dir">) => ({
  status,
  gemc,
  ...rangeQuery(ranges),
});

/** 1032px of the 1080px a list has at 1366 wide, so every number, date and status is whole. */
const COLUMNS: readonly Column<Row>[] = [
  {
    key: "poNumber",
    header: "Order no.",
    width: "120px",
    sortable: true,
    title: (row) => row.poNumber,
    render: (row) => (
      <Link to="/po/$id" params={{ id: row.id }} className="role-reference-link">
        {row.poNumber}
      </Link>
    ),
  },
  { key: "poDate", header: "Date", width: DATE_WIDTH, sortable: true, render: (row) => fmtDate(row.poDate) },
  qty("ordQty", "Ordered"),
  qty("dspQty", "Sent"),
  qty("balanceQty", "Left to send", false),
  qty("rcdQty", "Received"),
  {
    key: "status",
    header: "Status",
    width: "188px",
    sortable: true,
    render: (row) => (
      <span className="inline-flex items-center gap-1.5">
        <StatusCell status={row.status} />
        <MismatchTag count={row.openFlagCount} />
      </span>
    ),
  },
  {
    key: "actions",
    header: "Next step",
    width: "144px",
    align: "right",
    // An order with nothing left can still have a challan (C6), from its page.
    render: (row) =>
      row.balanceQty > 0 && (
        <Button variant="outline" size="sm" className="h-7" asChild>
          <Link to="/dc/create" search={{ po: row.id }} aria-label={`Make challan for order ${row.poNumber}`}>
            Make challan
          </Link>
        </Button>
      ),
  },
];

interface AddFilesProps {
  onUpload(run: UploadRun): void;
  onFolders(): void;
}

/** Order pages from this computer: single files, or whole folders of orders and receipts. */
function AddFiles({ onUpload, onFolders }: Readonly<AddFilesProps>) {
  const [open, setOpen] = useState(false);
  const pick = async () => {
    setOpen(false);
    const picked = await pickHtmlPages();
    if (picked?.length) onUpload(startUpload(picked, (file) => uploadHtml("po.upload", file)));
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Upload aria-hidden />
          Add files
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-60 flex-col p-1">
        <Button variant="ghost" size="sm" className="justify-start" onClick={() => void pick()}>
          <Upload aria-hidden />
          Choose order files
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="justify-start"
          onClick={() => {
            setOpen(false);
            onFolders();
          }}
        >
          <FolderOpen aria-hidden />
          Choose folders
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/** `/po` (SPEC-16 §2): find an order, see what is left to send, and make its challan (INV-65). */
export function POList() {
  const list = useListSearch<PoSearch>();
  const { search, setFilters } = list;
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const { page, pageSize, sort, dir, ...rest } = search;
  const filters = filtersOf(rest);
  const rows = useQuery(apiQuery("po.list", { query: { page, pageSize, sort, dir, ...filters } }));
  const searchBox = useSearchText(search.q, (q) => setFilters({ q }));
  const [upload, setUpload] = useState<UploadRun | null>(null);
  const [importing, setImporting] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Purchase orders"
        action={
          <>
            <Button variant="outline" size="sm" onClick={() => void navigate({ to: "/po/ingest-bhel" })}>
              <Monitor aria-hidden />
              Get from BHEL
            </Button>
            <AddFiles onUpload={setUpload} onFolders={() => setImporting(true)} />
            <Button size="sm" onClick={() => void navigate({ to: "/po/create" })}>
              <Plus aria-hidden />
              New order
            </Button>
          </>
        }
      />
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        <ListToolbar search={{ ...searchBox, placeholder: "Search orders" }}>
          <ButtonGroup
            label="Status"
            options={STATUS_FILTERS}
            value={search.status ?? "all"}
            onChange={(id) => setFilters({ status: id === "all" || id === search.status ? undefined : id })}
          />
          <Button
            variant={search.gemc ? "default" : "outline"}
            size="sm"
            aria-pressed={search.gemc === true}
            onClick={() => setFilters({ gemc: search.gemc ? undefined : true })}
          >
            GEMC only
          </Button>
          <ListFilters dateLabel="Order date" value={search} onChange={setFilters} />
        </ListToolbar>
        <DataTable
          embedded
          columns={COLUMNS}
          rows={rows.data?.items}
          {...tableQuery(rows)}
          emptyText={
            isFiltered(filters)
              ? "No order matches. Clear the search or the filters."
              : "No orders yet. Press Get from BHEL or Add files above."
          }
          rowHighlight={(row) => row.openFlagCount > 0}
          {...list.table}
        />
      </div>
      <FolderImport
        open={importing}
        onClose={() => setImporting(false)}
        onImported={() => void invalidate("po", "srv")}
      />
      <FileUploadModal
        run={upload}
        title="Add orders"
        onClose={() => {
          setUpload(null);
          void invalidate("po");
        }}
      />
    </div>
  );
}
