import type { IsoDate } from "@senstosales/domain";
import { defaultReportRange } from "@senstosales/domain";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { useDownload } from "../../../hooks/useDownload.ts";
import { useListSearch } from "../../../hooks/useListSearch.ts";
import { useSearchText } from "../../../hooks/useSearchText.ts";
import { api, apiQuery } from "../../../lib/api.ts";
import { searchText } from "../../../lib/search.ts";
import { cn } from "../../../lib/cn.ts";
import { todayIst } from "../../../lib/today.ts";
import {
  Button,
  ButtonGroup,
  DataTable,
  DatePicker,
  DownloadButton,
  ListToolbar,
  tableQuery,
  PageHeader,
  type Selection,
} from "../../common/index.ts";
import {
  DISPATCH_COLUMNS,
  PENDING_COLUMNS,
  type PendingRow,
  RECONCILIATION_COLUMNS,
  type ReconciliationRow,
} from "./columns.tsx";
import { dispatchSort, pendingSort, reconciliationSort, type ReportsSearch } from "./search.ts";

type Row = PendingRow | ReconciliationRow;
type Tab = "pending" | "reconciliation" | "dispatch";
type Range = { readonly from: IsoDate; readonly to: IsoDate };

/** The three reports, each with what it shows. The dates are the order's, or the challan's for goods sent. */
const TABS = [
  { id: "pending", label: "Items left to send", shows: "Items not fully sent yet, on orders dated between:" },
  {
    id: "reconciliation",
    label: "Ordered and received",
    shows: "What was ordered, sent, accepted and rejected, on orders dated between:",
  },
  { id: "dispatch", label: "Goods sent", shows: "Everything sent on challans dated between:" },
] as const;

/**
 * The selected rows, by PO item, with each one's PO: export-selected takes the POs (SPEC-13 §2, EC-43), and a row
 * selected on another page is no longer on screen to ask.
 */
function useRowSelection(rows: readonly Row[] | undefined) {
  const [selected, setSelected] = useState<ReadonlyMap<string, string>>(new Map());
  const selection: Selection<Row> = {
    rowKey: (r) => r.poItemId,
    selected: new Set(selected.keys()),
    onChange: (keys) => {
      const poOf = new Map([...selected, ...(rows ?? []).map((r) => [r.poItemId, r.poId] as const)]);
      const kept = [...keys].flatMap((key) => {
        const po = poOf.get(key);
        return po === undefined ? [] : [[key, po] as const];
      });
      setSelected(new Map(kept));
    },
  };
  return { selection, poIds: [...new Set(selected.values())], clear: () => setSelected(new Map()) };
}

/** The tabs' lists for the search; only the open tab's is read. */
function useReportRows(search: ReportsSearch, tab: Tab, range: Range) {
  const query = {
    page: search.page,
    pageSize: search.pageSize,
    dir: search.dir,
    ...range,
    q: searchText(search.q),
  };
  const pending = useQuery({
    ...apiQuery("reports.pending", { query: { ...query, sort: pendingSort(search.sort) } }),
    enabled: tab === "pending",
  });
  const reconciliation = useQuery({
    ...apiQuery("reports.reconciliation", { query: { ...query, sort: reconciliationSort(search.sort) } }),
    enabled: tab === "reconciliation",
  });
  const dispatch = useQuery({
    ...apiQuery("reports.dispatch", { query: { ...query, sort: dispatchSort(search.sort) } }),
    enabled: tab === "dispatch",
  });
  const active = { pending, reconciliation, dispatch }[tab];
  // Only the item tabs' rows are selectable: export-selected takes their POs.
  const itemTab = { pending, reconciliation, dispatch: undefined }[tab];
  const selectable = itemTab?.data?.items;
  return { pending, reconciliation, dispatch, active, selectable };
}

/** Download: the selected rows' POs (export-selected, then the selection clears), else the tab's workbook. */
function exportRequest(tab: Tab, search: ReportsSearch, range: Range, poIds: readonly string[]) {
  if (poIds.length > 0) return api.request("reports.exportSelected", { body: { poIds: [...poIds] } });
  // As legacy, the workbook covers the range in the tab's sort; the search box narrows only the screen.
  const query = { ...range, dir: search.dir };
  if (tab === "dispatch")
    return api.request("reports.dispatchExport", { query: { ...query, sort: dispatchSort(search.sort) } });
  return tab === "pending"
    ? api.request("reports.pendingExport", { query: { ...query, sort: pendingSort(search.sort) } })
    : api.request("reports.reconciliationExport", { query: { ...query, sort: reconciliationSort(search.sort) } });
}

interface PeriodProps {
  readonly shows: string;
  readonly range: Range;
  /** A range chosen by the user: Reset shows. */
  readonly rangeSet: boolean;
  onDate(key: keyof Range, value: IsoDate | ""): void;
  onReset(): void;
}

/** What the report shows, its dates and Reset (kept in its slot, INV-71). */
function Period(p: Readonly<PeriodProps>) {
  return (
    <div className="flex items-center gap-2 border-b border-border px-4 py-3">
      <p className="min-w-0 flex-1 truncate role-field-value" title={p.shows}>
        {p.shows}
      </p>
      <DatePicker value={p.range.from} onChange={(v) => p.onDate("from", v)} aria-label="From" className="w-40" />
      <span className="px-1 role-body-text-sm">to</span>
      <DatePicker value={p.range.to} onChange={(v) => p.onDate("to", v)} aria-label="To" className="w-40" />
      <Button
        variant="ghost"
        size="sm"
        title="Back to this financial year"
        onClick={p.onReset}
        className={cn(!p.rangeSet && "invisible")}
      >
        Reset
      </Button>
    </div>
  );
}

/** What the Excel button will save: the ticked rows' orders, else the whole report. */
function fileNote(tab: Tab, ticked: number): string {
  if (ticked > 0) return "Excel will have only the orders of the ticked rows.";
  if (tab === "dispatch") return "Excel has every row between these dates.";
  return "Excel has every row between these dates. Tick rows to get only their orders.";
}

/**
 * `/reports` (SPEC-17 §2): the Daily Reports screen. Three reports, each saying what it shows, a date range with
 * Reset, a search box, and Download Excel: the report's workbook for the range, or the selected rows' POs
 * (export-selected). Goods sent (A-16 reversed) shares the range: one day picked as both ends gives that day's summary.
 */
export function Reports() {
  const list = useListSearch<ReportsSearch>();
  const { search, setFilters } = list;
  const navigate = useNavigate();
  const tab: Tab = search.tab ?? "pending";
  const defaults = defaultReportRange(todayIst());
  const range = { from: search.from ?? defaults.from, to: search.to ?? defaults.to };
  const { pending, reconciliation, dispatch, active, selectable } = useReportRows(search, tab, range);
  const picked = useRowSelection(selectable);
  const searchBox = useSearchText(search.q, (q) => setFilters({ q }));
  const download = useDownload();

  const showTab = (next: Tab): void => {
    if (next === tab) return;
    picked.clear();
    const shown = next === "pending" ? undefined : next;
    void navigate({
      to: "/reports",
      search: (prev) => ({ ...prev, tab: shown, sort: undefined, q: undefined, page: 1 }),
      replace: true,
    });
  };

  const exportFile = (): Promise<void> =>
    download.run(async () => {
      const file = await exportRequest(tab, search, range, picked.poIds);
      if (picked.poIds.length > 0) picked.clear();
      return file;
    });

  const ticked = picked.selection.selected.size;
  const shows = TABS.find((t) => t.id === tab)?.shows ?? TABS[0].shows;

  const table = {
    ...list.table,
    ...tableQuery(active),
    emptyText: searchText(search.q) ? "Nothing matches your search." : "Nothing between these dates. Try other dates.",
  } as const;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Daily Reports"
        subtitle="Choose a report and the dates, then download it."
        action={
          <DownloadButton busy={download.busy} onClick={() => void exportFile()} className="w-48">
            {ticked > 0 ? `Download Excel (${ticked})` : "Download Excel"}
          </DownloadButton>
        }
      />
      <div>
        <ButtonGroup label="Report" options={TABS} value={tab} onChange={showTab} />
      </div>
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        <Period
          shows={shows}
          range={range}
          rangeSet={search.from !== undefined || search.to !== undefined}
          onDate={(key, value) => setFilters({ ...range, [key]: value === "" ? defaults[key] : value })}
          onReset={() => setFilters({ from: undefined, to: undefined })}
        />
        <ListToolbar search={{ ...searchBox, placeholder: "Search order or item" }}>
          <p className="w-[32rem] text-right role-helper-text">{fileNote(tab, ticked)}</p>
        </ListToolbar>
        {tab === "pending" && (
          <DataTable columns={PENDING_COLUMNS} rows={pending.data?.items} selection={picked.selection} {...table} />
        )}
        {tab === "reconciliation" && (
          <DataTable
            columns={RECONCILIATION_COLUMNS}
            rows={reconciliation.data?.items}
            selection={picked.selection}
            {...table}
          />
        )}
        {tab === "dispatch" && <DataTable columns={DISPATCH_COLUMNS} rows={dispatch.data?.items} {...table} />}
      </div>
    </div>
  );
}
