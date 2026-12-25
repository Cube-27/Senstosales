import {
  type ClipboardEvent,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useId,
} from "react";
import { Slot } from "radix-ui";

import { cn } from "../../lib/cn.ts";
import { Textarea } from "../ui/textarea.tsx";

export interface LineColumn {
  readonly label: string;
  /** A width class (`w-24`); one column without it takes the rest. */
  readonly width?: string;
  readonly align: "left" | "center" | "right";
}

/**
 * Marks an input as the sheet cell at `row`, `col`, for the arrow keys, Enter and pasting. Rows and columns count
 * over the whole sheet and may have gaps: a move goes to the nearest cell that way.
 */
export const sheetCell = (row: number, col: number) => ({ "data-cell": `${row},${col}` }) as const;

type CellInput = HTMLInputElement | HTMLTextAreaElement;

interface Cell {
  readonly input: CellInput;
  readonly row: number;
  readonly col: number;
}

function cellAt(input: CellInput): Cell {
  const [row = 0, col = 0] = (input.dataset["cell"] ?? "").split(",").map(Number);
  return { input, row, col };
}

const cellsIn = (root: Element): Cell[] =>
  [...root.querySelectorAll<CellInput>("[data-cell]:not(:disabled)")].map(cellAt);

const nearest = (cells: readonly Cell[], distance: (cell: Cell) => number): Cell | undefined =>
  cells.toSorted((a, b) => distance(a) - distance(b))[0];

/** The next cell up or down: the closest row that has one, then the closest column in it. */
const vertical = (cells: readonly Cell[], from: Cell, step: 1 | -1): Cell | undefined =>
  nearest(
    cells.filter((c) => (c.row - from.row) * step > 0),
    (c) => Math.abs(c.row - from.row) * 1000 + Math.abs(c.col - from.col),
  );

const horizontal = (cells: readonly Cell[], from: Cell, step: 1 | -1): Cell | undefined =>
  nearest(
    cells.filter((c) => c.row === from.row && (c.col - from.col) * step > 0),
    (c) => Math.abs(c.col - from.col),
  );

/** An arrow leaves the text only from its edge, or while the whole of it is selected, as it is on arrival. */
function leaves(input: CellInput, step: 1 | -1): boolean {
  const { selectionStart: start, selectionEnd: end, value } = input;
  if (start === 0 && end === value.length) return true;
  return start === end && start === (step === 1 ? value.length : 0);
}

function target(key: string, shift: boolean, from: Cell, cells: readonly Cell[]): Cell | undefined {
  if (key === "Enter") return vertical(cells, from, shift ? -1 : 1);
  // Up and down first move between the lines of a cell that has several.
  const lines = from.input instanceof HTMLTextAreaElement;
  if (key === "ArrowDown" && (!lines || leaves(from.input, 1))) return vertical(cells, from, 1);
  if (key === "ArrowUp" && (!lines || leaves(from.input, -1))) return vertical(cells, from, -1);
  if (key === "ArrowRight" && leaves(from.input, 1)) return horizontal(cells, from, 1);
  if (key === "ArrowLeft" && leaves(from.input, -1)) return horizontal(cells, from, -1);
  return undefined;
}

const isCell = (element: EventTarget): element is CellInput =>
  (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
  element.dataset["cell"] !== undefined;

/** Alt+Enter starts a new line inside a cell, as in Excel. */
function newLine(input: HTMLTextAreaElement): void {
  input.setRangeText("\n", input.selectionStart, input.selectionEnd, "end");
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function move(e: KeyboardEvent<HTMLElement>): void {
  if (!isCell(e.target)) return;
  if (e.key === "Enter" && e.altKey && e.target instanceof HTMLTextAreaElement) {
    e.preventDefault();
    newLine(e.target);
    return;
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  // A cell's own control may use the key (a date's calendar); Enter commits there and still moves on.
  if (e.defaultPrevented && e.key !== "Enter") return;
  const to = target(e.key, e.shiftKey, cellAt(e.target), cellsIn(e.currentTarget));
  if (e.key === "Enter") e.preventDefault();
  if (!to) return;
  e.preventDefault();
  to.input.focus();
  to.input.select();
}

const isNumber = (input: CellInput): boolean => input.inputMode === "decimal" || input.inputMode === "numeric";

/** Types `text` into a cell as the user would, so the form behind it hears the change. */
function type(input: CellInput, text: string): void {
  const lines = input instanceof HTMLTextAreaElement;
  // A one-line cell takes a line break or a tab as a space; a number loses the commas Excel shows it with.
  const plain = (lines ? text : text.replaceAll(/[\n\t]/g, " ")).trim();
  const value = isNumber(input) ? plain.replaceAll(",", "") : plain;
  const kind = lines ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(kind.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** A cell Excel put in quotes, its own quotes doubled. */
const QUOTED = /"((?:[^"]|"")*)"(?=[\t\n]|$)/y;

/** The cell starting at `at`. Excel quotes only a cell with a line break or a tab; other quotes are the user's. */
function clipCell(text: string, at: number): { value: string; end: number } {
  QUOTED.lastIndex = at;
  const quoted = QUOTED.exec(text)?.[1];
  if (quoted !== undefined && /[\n\t]/.test(quoted)) {
    return { value: quoted.replaceAll('""', '"'), end: QUOTED.lastIndex };
  }
  let end = at;
  while (end < text.length && text[end] !== "\t" && text[end] !== "\n") end += 1;
  return { value: text.slice(at, end), end };
}

/** The rows of cells copied from Excel, which ends each row with a line break. */
export function clipRows(e: ClipboardEvent<HTMLElement>): string[][] {
  const text = e.clipboardData.getData("text/plain").replaceAll("\r", "");
  const rows: string[][] = [[]];
  let at = 0;
  while (at <= text.length) {
    const { value, end } = clipCell(text, at);
    rows.at(-1)?.push(value);
    if (text[end] === "\n") rows.push([]);
    at = end + 1;
  }
  while (rows.length > 1 && rows.at(-1)?.join("") === "") rows.pop();
  return rows;
}

/** Pastes one copied cell. Plain words are left to the browser, which puts them in at the caret. */
function pasteOne(e: ClipboardEvent<HTMLElement>, input: CellInput, value: string): void {
  const text = e.clipboardData.getData("text/plain");
  if (text === "" || (value === text && !isNumber(input))) return;
  e.preventDefault();
  type(input, value);
}

/** Pastes cells copied from Excel: one into the selected cell, a block over the table's from there down and right. */
function paste(e: ClipboardEvent<HTMLElement>): void {
  if (!isCell(e.target)) return;
  const pasted = clipRows(e);
  if (pasted.length === 1 && pasted[0]?.length === 1) {
    pasteOne(e, e.target, pasted[0][0] ?? "");
    return;
  }
  const table = e.target.closest("table");
  if (table === null) return;
  e.preventDefault();
  const from = cellAt(e.target);
  const cells = cellsIn(table);
  const rows = [...new Set(cells.map((c) => c.row))].filter((row) => row >= from.row).toSorted((a, b) => a - b);
  for (const [i, values] of pasted.entries()) {
    const row = cells.filter((c) => c.row === rows[i] && c.col >= from.col).toSorted((a, b) => a.col - b.col);
    for (const [j, value] of values.entries()) {
      const cell = row[j];
      if (cell) type(cell.input, value);
    }
  }
}

export interface SheetProps {
  /** The document's name, printed at the top of it. */
  readonly title: string;
  /** Printed above the title: the supplier. */
  readonly heading?: ReactNode;
  readonly className?: string;
  /** Any cell changed: clears a message about the last save. */
  onEdit?(): void;
  readonly children: ReactNode;
}

/**
 * A document typed in as the user's Excel sheet of it: the printed layout, tinted cells to type in, and Excel's keys.
 * Enter and the arrows move between the cells marked with `sheetCell`; a block copied from Excel pastes over them.
 */
export function Sheet({ title, heading, className, onEdit, children }: Readonly<SheetProps>) {
  return (
    <section
      aria-label={title}
      onKeyDown={move}
      onPaste={paste}
      onChange={onEdit}
      className={cn("sheet border border-sheet-line bg-surface", className)}
    >
      <header className="border-b border-sheet-line px-4 py-3 text-center">
        {heading && <p className="role-body-text-sm">{heading}</p>}
        <h2 className="role-section-title">{title}</h2>
      </header>
      {children}
    </section>
  );
}

export interface SheetFieldProps {
  readonly label: string;
  /** Shown in place of nothing under the cell; the line is always there (C8). */
  readonly error?: string | undefined;
  readonly className?: string;
  /** The one control, or plain text for a cell that is only read. */
  readonly children: ReactElement;
  readonly readOnly?: boolean;
}

/** A labelled cell of the sheet's top part: the label's cell, then the value's, on one row of the grid. */
export function SheetField({ label, error, className, children, readOnly = false }: SheetFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className={cn("flex min-h-9 items-stretch border-b border-sheet-line", className)}>
      <label
        htmlFor={readOnly ? undefined : id}
        className="flex w-36 shrink-0 items-center border-r border-sheet-line bg-sheet-head px-3 role-body-text-sm"
      >
        {label}
      </label>
      {readOnly ? (
        <div className="flex min-w-0 flex-1 items-center px-3 role-body-text-sm">{children}</div>
      ) : (
        <div className="relative min-w-0 flex-1 sheet-input">
          <Slot.Root id={id} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}>
            {children}
          </Slot.Root>
          {error && (
            <p
              id={errorId}
              className="pointer-events-none absolute inset-y-0 right-10 flex items-center role-body-text-sm text-error"
            >
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** A cell of the sheet's top part that is only read: "—" when there is nothing to show. */
export function SheetValue({
  label,
  value,
  className = "",
}: {
  readonly label: string;
  readonly value: ReactNode;
  readonly className?: string;
}) {
  return (
    <SheetField label={label} readOnly className={className}>
      <span className="min-w-0 py-1 break-words whitespace-pre-wrap">
        {value === null || value === "" ? "—" : value}
      </span>
    </SheetField>
  );
}

/** A cell for text of several lines (an address, remarks): Enter moves on, Alt+Enter starts a new line. */
export function SheetTextarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <Textarea
      className={cn(
        "block h-full min-h-18 resize-none rounded-none border-0 bg-transparent role-table-cell outline-none hover:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

const ALIGN = { left: "text-left", center: "text-center", right: "text-right" } as const;

export interface SheetTableProps {
  readonly columns: readonly LineColumn[];
  /** Shown in one row in place of the lines; `null` when there are lines. */
  readonly empty: string | null;
  readonly children?: ReactNode;
}

/** The sheet's item grid: ruled like Excel, fixed widths (C8). Its rows are `<tr>`s of `SheetTable.Cell`s. */
export function SheetTable({ columns, empty, children }: SheetTableProps) {
  return (
    <table className="w-full table-fixed border-collapse">
      <colgroup>
        {columns.map((c) => (
          <col key={c.label} className={c.width} />
        ))}
      </colgroup>
      <thead className="bg-sheet-head">
        <tr>
          {columns.map((c) => (
            <th
              key={c.label}
              scope="col"
              className={cn(
                "border-r border-b border-sheet-line px-2 py-2 role-table-header last:border-r-0",
                ALIGN[c.align],
              )}
            >
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {empty === null ? (
          children
        ) : (
          <tr>
            <td colSpan={columns.length} className="border-b border-sheet-line py-10 text-center role-body-text">
              {empty}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

SheetTable.Cell = function SheetTableCell({
  align = "left",
  input = false,
  title,
  className,
  children,
}: {
  readonly align?: LineColumn["align"];
  /** A cell to type in. */
  readonly input?: boolean;
  readonly title?: string;
  readonly className?: string;
  readonly children?: ReactNode;
}) {
  return (
    <td
      title={title}
      className={cn(
        "h-9 border-r border-b border-sheet-line role-table-cell last:border-r-0",
        ALIGN[align],
        input ? "p-0 sheet-input" : "px-2",
        className,
      )}
    >
      {children}
    </td>
  );
};
