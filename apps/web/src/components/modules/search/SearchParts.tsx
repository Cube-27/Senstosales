// The search dialog's panes: the results under a heading per kind of document, with recent searches and the empty
// states, and the preview of the chosen one with the documents that go with it. Challan and invoice numbers carry
// their FY (INV-24), and no number is cut.
import { fmtDate, fmtFy, fmtMoney, fmtQty, type RouteOutput } from "@senstosales/schemas";

import { cn } from "../../../lib/cn.ts";
import { AlertCircle } from "../../../lib/icons.ts";
import { Badge, type BadgeProps, Button } from "../../common/index.ts";
import { DOC } from "../documents.ts";
import { DOC_TYPES, type DocType } from "./filters.ts";
import { dayOf, type RecentSearch } from "./history.ts";

type Hit = RouteOutput<"search.query">[number];
type Fy = NonNullable<Hit["financialYear"]>;

/** What each kind of document is called here: one of them, and several. */
export const DOC_WORDS: Record<DocType, { one: string; many: string }> = {
  po: { one: "Order", many: "Purchase orders" },
  dc: { one: "Challan", many: "Delivery challans" },
  invoice: { one: "Invoice", many: "Invoices" },
  srv: { one: "Store receipt", many: "Store receipts (SRV)" },
};

/** A document number with its FY where numbers restart each FY (INV-24): `12 · FY 2025-26`. */
const withFy = (number: string, fy: Fy | null): string => (fy === null ? number : `${number} · ${fmtFy(fy)}`);

/** Where a hit or a linked document opens. */
export interface Target {
  readonly type: DocType;
  readonly id: string;
}

/** The hits of each kind together, the kind of the best hit first; the arrow keys follow this order. */
export const byKind = (hits: readonly Hit[]): Hit[] => [...Map.groupBy(hits, (hit) => hit.type).values()].flat();

/** The legacy lists the five latest searches. */
const RECENT_SHOWN = 5;

function EmptyList({ text }: { readonly text: string }) {
  return (
    <div className="flex h-full items-center justify-center px-6 text-center">
      <p className="role-empty-text">{text}</p>
    </div>
  );
}

interface ListProps {
  /** In the order {@link byKind} gives. */
  readonly hits: readonly Hit[];
  readonly selected: number;
  onHover(index: number): void;
  onOpen(target: Target): void;
}

export function ResultList({
  searching,
  searchable,
  loading,
  recent,
  onRecent,
  ...list
}: Readonly<
  ListProps & {
    readonly searching: boolean;
    readonly searchable: boolean;
    readonly loading: boolean;
    readonly recent: readonly RecentSearch[];
    onRecent(recent: RecentSearch): void;
  }
>) {
  if (!searching && recent.length > 0) return <RecentSearches recent={recent} onRecent={onRecent} />;
  if (!searching) return <EmptyList text="Type a number, a material code or a name." />;
  if (list.hits.length === 0) {
    return <EmptyList text={loading && searchable ? "" : "Nothing found. Check the number, or type less of it."} />;
  }
  return <Hits {...list} />;
}

function Hits({ hits, selected, onHover, onOpen }: Readonly<ListProps>) {
  const kinds = Map.groupBy(
    hits.map((hit, index) => ({ hit, index })),
    ({ hit }) => hit.type,
  );
  return (
    <div role="listbox" aria-label="Search results">
      {[...kinds].map(([type, rows]) => (
        <div key={type} role="group" aria-label={DOC_WORDS[type].many}>
          <p aria-hidden className="px-4 pt-3 pb-1 role-field-label">
            {DOC_WORDS[type].many}
          </p>
          {rows.map(({ hit, index }) => (
            <HitRow
              key={hit.id}
              hit={hit}
              chosen={index === selected}
              onHover={() => onHover(index)}
              onOpen={() => onOpen(hit)}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function HitRow({
  hit,
  chosen,
  onHover,
  onOpen,
}: Readonly<{ hit: Hit; chosen: boolean; onHover(): void; onOpen(): void }>) {
  const Icon = DOC[hit.type].icon;
  return (
    <div
      role="option"
      aria-selected={chosen}
      tabIndex={-1}
      onMouseEnter={onHover}
      onClick={onOpen}
      onKeyDown={(e) => {
        // A focused option opens on Enter itself; the dialog's handler serves the search box.
        if (e.key !== "Enter") return;
        e.stopPropagation();
        onOpen();
      }}
      className={cn(
        "flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2",
        chosen ? "bg-primary/10 text-accent" : "hover:bg-surface-sunken",
      )}
    >
      <Icon className="size-4 shrink-0 text-accent" aria-hidden />
      <span className="min-w-0 break-words role-body-text">
        {DOC_WORDS[hit.type].one} {withFy(hit.number, hit.financialYear)}
        {/* Found by something else on it: its order number, an item or a name. */}
        {hit.match !== hit.number && <span className="block role-helper-text">Has {hit.match}</span>}
      </span>
    </div>
  );
}

function RecentSearches({
  recent,
  onRecent,
}: Readonly<{
  readonly recent: readonly RecentSearch[];
  onRecent(recent: RecentSearch): void;
}>) {
  return (
    <div className="p-3">
      <p className="mb-1 px-3 role-field-label">You searched for</p>
      {recent.slice(0, RECENT_SHOWN).map((r) => (
        <Button
          type="button"
          variant="ghost"
          key={`${r.query}-${r.timestamp}`}
          onClick={() => onRecent(r)}
          className="h-auto w-full flex-col items-stretch gap-0 px-3 py-2 text-left whitespace-normal"
        >
          <span className="break-words role-body-text">{r.query}</span>
          <span className="role-helper-text">
            {r.filters.types.length < DOC_TYPES.length
              ? `${r.filters.types.map((type) => DOC_WORDS[type].many).join(", ")} · `
              : ""}
            {fmtDate(dayOf(r.timestamp))}
          </span>
        </Button>
      ))}
    </div>
  );
}

const STATUS_COLOR: Record<NonNullable<Hit["status"]>, NonNullable<BadgeProps["color"]>> = {
  Pending: "warning",
  Delivered: "primary",
  Closed: "success",
};

export function Preview({ hit, onOpen }: Readonly<{ hit: Hit | undefined; onOpen(target: Target): void }>) {
  if (!hit) return <EmptyList text="What you find is shown here before you open it." />;
  const { one } = DOC_WORDS[hit.type];
  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="break-words role-heading-md">
            {one} {withFy(hit.number, hit.financialYear)}
          </h2>
          <p className="role-page-subtitle">{hit.date === null ? "No date" : fmtDate(hit.date)}</p>
          {hit.hasFlags && (
            <p className="mt-2 flex items-center gap-2 text-warning role-body-text-sm">
              <AlertCircle className="size-4" aria-hidden />
              Has a mismatch
            </p>
          )}
        </div>
        {hit.status && (
          <Badge color={STATUS_COLOR[hit.status]} size="sm">
            {hit.status}
          </Badge>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-4">
        <div>
          <dt className="role-field-label">Quantity</dt>
          <dd className="role-field-value">{hit.qty === null ? "—" : fmtQty(hit.qty)}</dd>
        </div>
        <div>
          <dt className="role-field-label">Value</dt>
          <dd className="role-field-value">{hit.value === null ? "—" : fmtMoney(hit.value, { gemc: false })}</dd>
        </div>
      </dl>

      <div>
        <p className="mb-2 role-field-label">Goes with</p>
        <LinkedDocuments hit={hit} onOpen={onOpen} />
      </div>

      <Button className="self-start" onClick={() => onOpen(hit)}>
        Open {one.toLowerCase()}
      </Button>
    </div>
  );
}

/** Which linked documents a hit shows: every kind but its own, challan and invoice numbers with their FY. */
function linkChips(hit: Hit): Array<{ key: string; label: string; target: Target }> {
  const { po, dcs, invoices, srvs } = hit.links;
  const groups: Array<[DocType, ReadonlyArray<{ id: string; number: string; financialYear?: Fy | null }>]> = [
    ["po", po ? [po] : []],
    ["dc", dcs],
    ["invoice", invoices],
    ["srv", srvs],
  ];
  return groups.flatMap(([type, docs]) =>
    type === hit.type
      ? []
      : docs.map((d) => ({
          key: `${type}-${d.id}`,
          label: `${DOC_WORDS[type].one} ${withFy(d.number, d.financialYear ?? null)}`,
          target: { type, id: d.id },
        })),
  );
}

function LinkedDocuments({ hit, onOpen }: Readonly<{ hit: Hit; onOpen(target: Target): void }>) {
  const chips = linkChips(hit);
  if (chips.length === 0) return <p className="role-empty-text">No other documents yet</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {chips.map((chip) => (
        <Button key={chip.key} type="button" variant="outline" size="sm" onClick={() => onOpen(chip.target)}>
          {chip.label}
        </Button>
      ))}
    </div>
  );
}
