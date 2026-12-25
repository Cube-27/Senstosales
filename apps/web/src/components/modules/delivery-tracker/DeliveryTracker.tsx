import { fmtCount, fmtDate, fmtMoneyCompactSpaced, type RouteOutput } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { useDownload } from "../../../hooks/useDownload.ts";
import { useListSearch } from "../../../hooks/useListSearch.ts";
import { useSearchText } from "../../../hooks/useSearchText.ts";
import { api, apiQuery } from "../../../lib/api.ts";
import { todayIst } from "../../../lib/today.ts";
import {
  Badge,
  Button,
  type Column,
  DataTable,
  DownloadButton,
  ListToolbar,
  materialTitle,
  PageHeader,
  qtyColumn,
  StatCard,
  StatCardRow,
  tableQuery,
} from "../../common/index.ts";
import { anyFilter, CLEARED, isActive, toggleChip, toggleStatus } from "./chips.ts";
import { type TrackerStatus, type TrackerSearch, trackerFilters } from "./search.ts";
import { SmartFilterChips } from "./SmartFilterChips.tsx";
import { TrackerFilters } from "./TrackerFilters.tsx";

type Lot = RouteOutput<"deliveryTracker.list">["items"][number];

const inDays = (n: number): string => `${n} ${n === 1 ? "day" : "days"}`;

/** How the lot stands today, in words. A lot past its date that the API does not call overdue is sent in full. */
function Timing({ lot: { daysToDue: days, overdue, balanceQty } }: { readonly lot: Lot }) {
  if (balanceQty <= 0 || (days !== null && days < 0 && !overdue)) return <Badge color="success">All sent</Badge>;
  if (days === null) return "—";
  if (days < 0) return <Badge color="error">{inDays(-days)} late</Badge>;
  if (days === 0) return <Badge color="warning">Due today</Badge>;
  return <Badge>Due in {inDays(days)}</Badge>;
}

const dueTitle = (l: Lot): string =>
  l.entryAllowDate === null
    ? `Due ${fmtDate(l.delyDate)}`
    : `Due ${fmtDate(l.delyDate)}. Entry allowed from ${fmtDate(l.entryAllowDate)}`;

/**
 * The pixel columns take 904px, which leaves the item 176px of the 1080px at 1366 wide: numbers and dates show whole,
 * and the item's name may be cut.
 */
const COLUMNS: Column<Lot>[] = [
  {
    key: "poNumber",
    header: "Order",
    width: "116px",
    sortable: true,
    title: (l) => l.poNumber,
    render: (l) => (
      <Link to="/po/$id" params={{ id: l.poId }} className="role-reference-link">
        {l.poNumber}
      </Link>
    ),
  },
  {
    key: "item",
    header: "Item",
    width: "auto",
    minWidth: 176,
    title: (l) => materialTitle(`Lot ${l.lotNo}`, l.materialCode, l.description),
    render: (l) => materialTitle(`Lot ${l.lotNo}`, l.materialCode, l.description),
  },
  {
    key: "delyDate",
    header: "Due date",
    width: "108px",
    sortable: true,
    title: dueTitle,
    render: (l) => fmtDate(l.delyDate),
  },
  { key: "daysToDue", header: "Late?", width: "140px", render: (l) => <Timing lot={l} /> },
  qtyColumn<Lot>("ordQty", "Ordered", (l) => l.ordQty, { sortable: true, width: "100px" }),
  qtyColumn<Lot>("dspQty", "Sent", (l) => l.dspQty, { sortable: true, width: "100px" }),
  qtyColumn<Lot>("rcdQty", "Received", (l) => l.rcdQty, { sortable: true, width: "100px" }),
  qtyColumn<Lot>("balanceQty", "Left to send", (l) => l.balanceQty, { width: "100px" }),
  {
    key: "action",
    header: "",
    width: "140px",
    align: "right",
    render: (l) =>
      l.balanceQty > 0 && (
        <Button asChild variant="outline" size="sm">
          <Link to="/dc/create" search={{ po: l.poId }} aria-label={`Make challan for order ${l.poNumber}`}>
            Make challan
          </Link>
        </Button>
      ),
  },
];

/** The three counts, each also a filter (D-0240). */
const STATUS_CARDS = [
  { status: "overdue", title: "Late", count: "overdueCount", color: "error" },
  { status: "due-soon", title: "Due in the next 7 days", count: "dueSoonCount", color: "primary" },
  { status: "due-this-month", title: "Due this month", count: "dueThisMonthCount", color: "primary" },
] as const;

function TrackerStats({ search, onToggle }: Readonly<{ search: TrackerSearch; onToggle(s: TrackerStatus): void }>) {
  const stats = useQuery(apiQuery("deliveryTracker.stats", { query: trackerFilters(search) })).data;
  return (
    <StatCardRow>
      {STATUS_CARDS.map(({ status, title, count, color }) => (
        <StatCard
          key={status}
          title={title}
          value={stats ? fmtCount(stats[count]) : "—"}
          color={color}
          onClick={() => onToggle(status)}
          isActive={search.status === status}
        />
      ))}
      <StatCard title="Value left to send" value={stats ? fmtMoneyCompactSpaced(stats.pendingValue) : "—"} />
    </StatCardRow>
  );
}

/**
 * `/delivery-tracker` (SPEC-17 §2): what is still to be sent, and what is late. The scheduled lots with the counts,
 * quick filters, More filters and the Excel download (SPEC-13). Late lots are highlighted.
 */
export function DeliveryTracker() {
  const list = useListSearch<TrackerSearch>();
  const { search, setFilters } = list;
  const filters = trackerFilters(search);
  const lots = useQuery(
    apiQuery("deliveryTracker.list", {
      // Oldest due date first, so what is late is on top. The workbook keeps its own order when no sort is chosen.
      query: {
        ...filters,
        page: search.page,
        pageSize: search.pageSize,
        sort: search.sort ?? "delyDate",
        dir: search.dir,
      },
    }),
  );
  const searchBox = useSearchText(search.q, (q) => setFilters({ q }));
  const download = useDownload();
  const today = todayIst();

  const exportFile = () =>
    download.run(() =>
      api.request("deliveryTracker.export", { query: { ...filters, sort: search.sort, dir: search.dir } }),
    );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Delivery Tracker"
        subtitle="What is still to be sent, and what is late? Quantities are for the whole item, not one lot."
        action={
          <DownloadButton busy={download.busy} onClick={() => void exportFile()}>
            Download Excel
          </DownloadButton>
        }
      />
      <TrackerStats search={search} onToggle={(status) => setFilters(toggleStatus(status, search))} />
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        <ListToolbar search={{ ...searchBox, placeholder: "Search order or item" }}>
          <TrackerFilters
            search={search}
            onChange={setFilters}
            onClear={() => setFilters(CLEARED)}
            canClear={anyFilter(search)}
          />
        </ListToolbar>
        <SmartFilterChips
          isActive={(chip) => isActive(chip, search, today)}
          onToggle={(chip) => setFilters(toggleChip(chip, search, today))}
          onClear={() => setFilters(CLEARED)}
          canClear={anyFilter(search)}
        />
        <DataTable
          columns={COLUMNS}
          rows={lots.data?.items}
          {...tableQuery(lots)}
          {...list.table}
          emptyText={
            anyFilter(search) ? "Nothing matches. Press Show all to see every item." : "Nothing is left to send."
          }
          rowHighlight={(l) => l.overdue}
        />
      </div>
    </div>
  );
}
