import { type ClipboardEvent, type KeyboardEvent, type ReactElement, type ReactNode, useId } from "react";
import { Slot } from "radix-ui";

import { cn } from "../../lib/cn.ts";
import type { LineColumn } from "./LineTable.tsx";

/**
 * Marks an input as the sheet cell at `row`, `col`, for the arrow keys, Enter and pasting. Rows and columns count
 * over the whole sheet and may have gaps: a move goes to the nearest cell that way.
 */
export const sheetCell = (row: number, col: number) => ({ "data-cell": `${row},${col}` }) as const;

interface Cell {
  readonly input: HTMLInputElement;
  readonly row: number;
  readonly col: number;
}

function cellAt(input: HTMLInputElement): Cell {
  const [row = 0, col = 0] = (input.dataset["cell"] ?? "").split(",").map(Number);
  return { input, row, col };
}

const cellsIn = (root: Element): Cell[] =>
  [...root.querySelectorAll<HTMLInputElement>("input[data-cell]:not(:disabled)")].map(cellAt);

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

/** Left and right leave a cell only from its edge, or while its whole text is selected, as it is on arrival. */
function leaves(input: HTMLInputElement, step: 1 | -1): boolean {
  const { selectionStart: start, selectionEnd: end, value } = input;
  if (start === 0 && end === value.length) return true;
  return start === end && start === (step === 1 ? value.length : 0);
}

function target(key: string, shift: boolean, from: Cell, cells: readonly Cell[]): Cell | undefined {
  if (key === "Enter") return vertical(cells, from, shift ? -1 : 1);
  if (key === "ArrowDown") return vertical(cells, from, 1);
  if (key === "ArrowUp") return vertical(cells, from, -1);
  if (key === "ArrowRight" && leaves(from.input, 1)) return horizontal(cells, from, 1);
  if (key === "ArrowLeft" && leaves(from.input, -1)) return horizontal(cells, from, -1);
  return undefined;
}

const isCell = (element: EventTarget): element is HTMLInputElement =>
  element instanceof HTMLInputElement && element.dataset["cell"] !== undefined;

function move(e: KeyboardEvent<HTMLElement>): void {
  if (!isCell(e.target) || e.ctrlKey || e.altKey || e.metaKey) return;
  // A cell's own control may use the key (a date's calendar); Enter commits there and still moves on.
  if (e.defaultPrevented && e.key !== "Enter") return;
  const to = target(e.key, e.shiftKey, cellAt(e.target), cellsIn(e.currentTarget));
  if (e.key === "Enter") e.preventDefault();
  if (!to) return;
  e.preventDefault();
  to.input.focus();
  to.input.select();
}

/** Types `text` into a cell as the user would, so the form behind it hears the change. */
function type(input: HTMLInputElement, text: string): void {
  const plain = text.trim();
  const value = input.inputMode === "decimal" || input.inputMode === "numeric" ? plain.replaceAll(",", "") : plain;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Pastes a block copied from Excel over the table's cells, from the selected one down and to the right. */
function paste(e: ClipboardEvent<HTMLElement>): void {
  if (!isCell(e.target)) return;
  const table = e.target.closest("table");
  const text = e.clipboardData.getData("text/plain").replaceAll("\r", "").replace(/\n+$/, "");
  if (table === null || !/[\t\n]/.test(text)) return;
  e.preventDefault();
  const from = cellAt(e.target);
  const cells = cellsIn(table);
  const rows = [...new Set(cells.map((c) => c.row))].filter((row) => row >= from.row).toSorted((a, b) => a - b);
  for (const [i, line] of text.split("\n").entries()) {
    const row = cells.filter((c) => c.row === rows[i] && c.col >= from.col).toSorted((a, b) => a.col - b.col);
    for (const [j, value] of line.split("\t").entries()) {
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
  readonly children: ReactNode;
}

/**
 * A document typed in as the user's Excel sheet of it: the printed layout, tinted cells to type in, and Excel's keys.
 * Enter and the arrows move between the cells marked with `sheetCell`; a block copied from Excel pastes over them.
 */
export function Sheet({ title, heading, className, children }: SheetProps) {
  return (
    <section
      aria-label={title}
      onKeyDown={move}
      onPaste={paste}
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
