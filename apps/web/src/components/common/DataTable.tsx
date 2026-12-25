import { type ColumnDef, flexRender, type RowData, tableFeatures, useTable } from "@tanstack/react-table";
import { type ReactNode, useMemo } from "react";

import { PAGE_SIZES } from "@senstosales/schemas/paging";

import { ArrowDown, ArrowUp, Loading, Sortable } from "../../lib/icons.ts";
import { cn } from "../../lib/cn.ts";
import { Checkbox } from "../ui/checkbox.tsx";
import { Pagination } from "./Pagination.tsx";

/**
 * One column (SPEC-14 §4.2). `width` is required: the table never sizes a column by its content (C8, INV-70). It is
 * pixels, a percentage, or `auto` for the one free-text column that takes the width the others leave.
 */
export interface Column<Row> {
  readonly key: string;
  readonly header: string;
  readonly width: string;
  /** The least width of the `auto` column, in pixels: what its content needs, so a narrow window scrolls the table
   * sideways rather than cutting it. Without it the column may shrink to `AUTO_FLOOR`. */
  readonly minWidth?: number;
  readonly align?: "left" | "right";
  readonly sortable?: boolean;
  /** The cell's content; without it the cell shows `row[key]`. */
  readonly render?: (row: Row) => ReactNode;
  /** The full text of a truncated cell; without it a plain cell's own value. */
  readonly title?: (row: Row) => string;
}

export interface DataTableProps<Row> {
  readonly columns: readonly Column<Row>[];
  readonly rows: readonly Row[] | undefined;
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly sort?: { readonly key: string; readonly dir: "asc" | "desc" } | undefined;
  readonly state: "loading" | "ready" | "error";
  readonly error?: string | undefined;
  readonly emptyText: string;
  /**
   * A document's own lines, all known (`total` is final): the body is only as tall as they need, up to ten rows, so
   * what follows the table is not pushed off the screen. Paging still moves nothing (C8). Lists leave it out.
   */
  readonly fitRows?: boolean;
  /** Inside a panel that has its own border: the table draws none. */
  readonly embedded?: boolean;
  onPage(page: number): void;
  onPageSize(size: number): void;
  onSort(key: string): void;
  /** Flagged rows (§12.3): a tinted row with a bar on its left edge. */
  readonly rowHighlight?: (row: Row) => boolean;
  /** A click anywhere on a row (a control in the row handles its own click). */
  readonly onRowClick?: (row: Row) => void;
  /**
   * Selectable rows (the legacy report tabs): a checkbox column first, a header box for the page's rows, and a click
   * on a row toggles it unless `onRowClick` is given.
   */
  readonly selection?: Selection<Row>;
}

export interface Selection<Row> {
  readonly rowKey: (row: Row) => string;
  readonly selected: ReadonlySet<string>;
  onChange(selected: ReadonlySet<string>): void;
}

const SELECT_WIDTH = 40;

/** The least width of a percentage column. */
const SHARE_FLOOR = 160;
/** The least width of an `auto` column without its own `minWidth`. */
const AUTO_FLOOR = 48;

/**
 * The table's least width: its pixel columns at their widths, each percentage column at `SHARE_FLOOR` and the `auto`
 * column at its `minWidth`. A narrower window scrolls the table sideways instead of squeezing a column.
 */
const minWidth = (columns: readonly Pick<Column<never>, "width" | "minWidth">[], selectable: boolean): number =>
  columns.reduce((sum, column) => sum + leastWidth(column), selectable ? SELECT_WIDTH : 0);

function leastWidth({ width, minWidth: floor = AUTO_FLOOR }: Pick<Column<never>, "width" | "minWidth">): number {
  if (width === "auto") return floor;
  return width.endsWith("%") ? SHARE_FLOOR : Number.parseFloat(width);
}

/** The selection with `key` toggled. */
function toggled(selected: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(selected);
  if (!next.delete(key)) next.add(key);
  return next;
}

interface ListQuery {
  readonly data?: { readonly total: number } | undefined;
  readonly isError: boolean;
  readonly isFetching: boolean;
  readonly error: Error | null;
}

function queryState(q: ListQuery): DataTableProps<unknown>["state"] {
  if (q.isError) return "error";
  return q.isFetching ? "loading" : "ready";
}

/** A list query's total, state and error as the table takes them. */
export const tableQuery = (q: ListQuery) => ({
  total: q.data?.total ?? 0,
  state: queryState(q),
  error: q.error?.message,
});

/** Every body row is this tall. */
const ROW_HEIGHT = 40;
/** The body always shows this many rows, the smallest page; a larger page scrolls inside it under a sticky header,
 * so a page-size change moves nothing around the table (C8). */
const VISIBLE_ROWS = PAGE_SIZES[0];
/** The header row, `h-9`. */
const HEADER_HEIGHT = 36;
const FEATURES = tableFeatures({});

/** A cell's own value as text: `row[key]`, with "—" for no value. */
function plainValue(row: unknown, key: string): string {
  const value: unknown = typeof row === "object" && row !== null ? Reflect.get(row, key) : undefined;
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

type Sort = DataTableProps<unknown>["sort"];

function ariaSort(key: string, sortable: boolean, sort: Sort) {
  if (!sortable) return undefined;
  if (sort?.key !== key) return "none";
  return sort.dir === "asc" ? "ascending" : "descending";
}

interface HeaderProps {
  readonly column: Pick<Column<never>, "key" | "header" | "align" | "sortable">;
  readonly sort: Sort;
  onSort(key: string): void;
}

const SORT_ICON = { ascending: ArrowUp, descending: ArrowDown, none: Sortable };

function Header({ column, sort, onSort }: Readonly<HeaderProps>) {
  const sorted = ariaSort(column.key, column.sortable ?? false, sort);
  const Icon = SORT_ICON[sorted ?? "none"];
  return (
    <th
      scope="col"
      aria-sort={sorted}
      className={cn(
        "relative h-9 overflow-hidden px-3 whitespace-nowrap role-table-header",
        column.align === "right" && "text-right",
      )}
    >
      {column.sortable ? (
        <button
          type="button"
          onClick={() => onSort(column.key)}
          className="relative inline-block max-w-full align-middle hover:text-foreground"
        >
          <span className="block truncate">{column.header}</span>
          {/* Beside the text, in the cell's padding when the text fills the column, so the arrow never takes the
              header's own width (UI-HDR). */}
          <Icon
            className={cn(
              "absolute top-1/2 size-3 -translate-y-1/2",
              column.align === "right" ? "right-full mr-0.5" : "left-full ml-0.5",
              sorted === "none" ? "text-tertiary opacity-50" : "text-accent",
            )}
            aria-hidden
          />
        </button>
      ) : (
        <span className="block truncate">{column.header}</span>
      )}
    </th>
  );
}

/** The header box: checked when every row of the page is selected, mixed when some are. */
function SelectAll<Row>({ selection, rows }: { readonly selection: Selection<Row>; readonly rows: readonly Row[] }) {
  const keys = rows.map(selection.rowKey);
  const count = keys.filter((key) => selection.selected.has(key)).length;
  const all = count > 0 && count === keys.length;
  const toggle = (): void => {
    const next = new Set(selection.selected);
    for (const key of keys) {
      if (all) next.delete(key);
      else next.add(key);
    }
    selection.onChange(next);
  };
  return (
    <th scope="col" className="h-9 px-3">
      <Checkbox
        aria-label="Select all rows on this page"
        checked={all || (count > 0 && "indeterminate")}
        disabled={keys.length === 0}
        onCheckedChange={toggle}
        className="size-4 bg-surface align-middle"
      />
    </th>
  );
}

function SelectRow<Row>({
  selection,
  row,
  n,
}: {
  readonly selection: Selection<Row>;
  readonly row: Row;
  readonly n: number;
}) {
  const key = selection.rowKey(row);
  return (
    // The row's own click would toggle it a second time.
    <td className="px-3" onClick={(e) => e.stopPropagation()}>
      <Checkbox
        aria-label={`Select row ${n}`}
        checked={selection.selected.has(key)}
        onCheckedChange={() => selection.onChange(toggled(selection.selected, key))}
        className="size-4 bg-surface align-middle"
      />
    </td>
  );
}

/** Loading, empty or error: one cell filling the reserved body, so the footprint never changes (INV-71). */
type BodyStateProps = Pick<DataTableProps<never>, "state" | "error" | "emptyText"> & {
  readonly colSpan: number;
  readonly visibleRows: number;
};

function BodyState({ state, error, emptyText, colSpan, visibleRows }: Readonly<BodyStateProps>) {
  let content = <span className="role-empty-text">{emptyText}</span>;
  if (state === "loading") {
    content = (
      <span role="status" className="inline-flex items-center gap-2 role-empty-text">
        <Loading className="size-4 animate-spin" aria-hidden />
        Loading...
      </span>
    );
  } else if (state === "error") {
    content = (
      <span role="alert" className="role-empty-text text-error">
        {error ?? "Something went wrong"}
      </span>
    );
  }
  return (
    // Every body row has the same 1px bottom border, so the collapsed table is the same height in every state.
    <tr className="border-b border-transparent">
      <td colSpan={colSpan} className="text-center align-middle" style={{ height: visibleRows * ROW_HEIGHT }}>
        {content}
      </td>
    </tr>
  );
}

type FootProps = Pick<DataTableProps<never>, "page" | "pageSize" | "total" | "onPage" | "onPageSize" | "fitRows">;

/**
 * The pager, once there are more than ten rows. A list keeps its empty place, since a filter can bring the pager back
 * (C8); a document's own lines do not.
 */
function Foot({ page, pageSize, total, onPage, onPageSize, fitRows }: Readonly<FootProps>) {
  // A later page has it whatever the total, so there is a way back from a page that no longer has rows.
  const paged = total > PAGE_SIZES[0] || page > 1;
  if (!paged && fitRows) return null;
  return (
    <Pagination
      page={page}
      pageSize={pageSize}
      total={total}
      onPage={onPage}
      onPageSize={onPageSize}
      className={cn("border-t border-border", !paged && "invisible")}
    />
  );
}

/**
 * The shared list table (ARCHITECTURE §12.3, C8, INV-70, INV-71) on TanStack Table: fixed layout with each column's
 * own width, single-line cells truncated with a `title`, a body reserved for a full page (short pages padded with
 * `aria-hidden` filler rows), loading/empty/error inside that body with the header mounted, and the pager's place
 * always kept. The pager shows once the rows are more than the smallest page (owner, D-0675).
 */
export function DataTable<Row extends RowData>(props: Readonly<DataTableProps<Row>>) {
  const { columns, rows, state, rowHighlight, onRowClick, selection } = props;
  const defs = useMemo<ColumnDef<typeof FEATURES, Row>[]>(
    () =>
      columns.map((column) => ({
        id: column.key,
        header: column.header,
        cell: ({ row }) => (column.render ? column.render(row.original) : plainValue(row.original, column.key)),
      })),
    [columns],
  );
  const data = useMemo(() => [...(rows ?? [])], [rows]);
  const table = useTable({ features: FEATURES, columns: defs, data });
  const bodyRows = table.getRowModel().rows;
  // Rows already on screen stay while the next page loads (keepPreviousData); with none, the body says it loads.
  const showRows = state !== "error" && bodyRows.length > 0;
  const colSpan = columns.length + (selection ? 1 : 0);
  const visibleRows = props.fitRows ? Math.min(VISIBLE_ROWS, Math.max(1, props.total)) : VISIBLE_ROWS;
  const rowClick =
    onRowClick ?? (selection && ((row: Row) => selection.onChange(toggled(selection.selected, selection.rowKey(row)))));

  return (
    <div
      className={cn(
        "flex w-full flex-col overflow-hidden bg-surface",
        !props.embedded && "rounded-md border border-border",
      )}
    >
      <div className="overflow-x-auto">
        {/* It scrolls only with more rows than fit: at 125% the borders alone are a part of a pixel too tall, which would
            draw a scrollbar with nothing to scroll. The gutter is always reserved, in the header's colour beside the
            header, so a scrollbar appearing never narrows the columns. */}
        <section
          aria-label="Table rows"
          // Focusable, so the rows of a larger page can be scrolled from the keyboard.
          tabIndex={0}
          // As wide as the table plus the gutter, and at least the container, so only the outer box scrolls sideways.
          className={cn(
            "w-fit min-w-full bg-[linear-gradient(var(--sheet-head),var(--sheet-head))] bg-no-repeat [scrollbar-gutter:stable]",
            showRows && bodyRows.length > visibleRows ? "overflow-y-auto" : "overflow-y-hidden",
          )}
          style={{ height: HEADER_HEIGHT + visibleRows * ROW_HEIGHT, backgroundSize: `100% ${HEADER_HEIGHT}px` }}
        >
          <table
            className="w-full table-fixed border-collapse text-left"
            style={{ minWidth: minWidth(columns, selection !== undefined) }}
            aria-busy={state === "loading"}
          >
            <colgroup>
              {selection && <col style={{ width: SELECT_WIDTH }} />}
              {columns.map((column) => (
                <col key={column.key} style={{ width: column.width }} />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-10 bg-sheet-head">
              <tr className="border-b border-border">
                {/* Only the rows on screen: an error hides the cached ones. */}
                {selection && <SelectAll selection={selection} rows={showRows ? data : []} />}
                {columns.map((column) => (
                  <Header key={column.key} column={column} sort={props.sort} onSort={props.onSort} />
                ))}
              </tr>
            </thead>
            <tbody className={cn(state === "loading" && showRows && "opacity-80")}>
              {showRows ? (
                <>
                  {bodyRows.map((row, n) => (
                    <tr
                      key={row.id}
                      style={{ height: ROW_HEIGHT }}
                      data-highlighted={rowHighlight?.(row.original) || undefined}
                      onClick={
                        rowClick &&
                        ((e) => {
                          // A link in the row opens its document (a modifier-click a new tab) without the row's click.
                          if (e.target instanceof Element && e.target.closest("a")) return;
                          rowClick(row.original);
                        })
                      }
                      className={cn(
                        "border-b border-border/50 hover:bg-surface-sunken/65 data-[highlighted]:bg-warning/[0.04] data-[highlighted]:shadow-[inset_2px_0_0_var(--warning)]",
                        rowClick && "cursor-pointer",
                      )}
                    >
                      {selection && <SelectRow selection={selection} row={row.original} n={n + 1} />}
                      {row.getAllCells().map((cell, i) => {
                        const column = columns[i];
                        if (!column) return null;
                        return (
                          <td
                            key={cell.id}
                            title={
                              column.title?.(row.original) ??
                              (column.render ? undefined : plainValue(row.original, column.key))
                            }
                            className={cn(
                              "overflow-hidden px-3 text-ellipsis whitespace-nowrap role-table-cell",
                              column.align === "right" && "text-right",
                            )}
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {Array.from({ length: Math.max(0, visibleRows - bodyRows.length) }, (_, i) => (
                    <tr
                      key={`filler-${i}`}
                      aria-hidden
                      style={{ height: ROW_HEIGHT }}
                      className="border-b border-transparent"
                    >
                      <td colSpan={colSpan} />
                    </tr>
                  ))}
                </>
              ) : (
                <BodyState
                  state={state}
                  error={props.error}
                  emptyText={props.emptyText}
                  colSpan={colSpan}
                  visibleRows={visibleRows}
                />
              )}
            </tbody>
          </table>
        </section>
      </div>
      <Foot {...props} />
    </div>
  );
}
