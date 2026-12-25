// A query's result as people see it (INV-122): the cells of a table, the bars of a chart and the rows of an Excel file,
// all formatted here from the stored figures. The model picks a result by its name; it never retypes a number.
import type { Row as SheetRow } from "@senstosales/documents";
import { fileSafe, TABLE } from "@senstosales/documents/catalog";
import type { IsoDate, Money, Qty } from "@senstosales/domain";
import type { RouteOutput } from "@senstosales/schemas";
import { fmtCount, fmtDate, fmtDateMonthName, fmtMoney, fmtQty, moneyNumber, qtyNumber } from "@senstosales/schemas";

import { BadQuestion, type Column, type Kind, type Table, type Value } from "./query.ts";

type Block = NonNullable<RouteOutput<"assistant.ask">["answer"]>["blocks"][number];

/** A rate keeps the 5 decimals of a GEMC order when it needs them. */
const PAISE = 1000;
const precision = (kind: Kind, value: number) => ({ gemc: kind === "rate" && value % PAISE !== 0 });

/** A value as the screens print it; an empty one is blank. */
export function shown(kind: Kind, value: Value): string {
  if (value === null) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (kind === "date") return fmtDate(value as IsoDate);
  if (kind === "month") return fmtDateMonthName(`${value}-01` as IsoDate).slice(3);
  if (typeof value === "string") return value;
  if (kind === "qty") return fmtQty(value as Qty);
  if (kind === "money" || kind === "rate") return fmtMoney(value as Money, precision(kind, value));
  if (kind === "percent") return `${value}%`;
  return Number.isInteger(value) ? fmtCount(value) : String(value);
}

const NOT_NUMBERS: ReadonlySet<Kind> = new Set(["text", "date", "month", "flag"]);
const isNumeric = (kind: Kind) => !NOT_NUMBERS.has(kind);

export interface Result {
  readonly id: string;
  readonly table: Table;
  /** What it was last shown or offered as, which names its Excel file. */
  title: string;
}

/** The most rows a table and bars a chart put on the screen; the Excel file has them all. */
const TABLE_ROWS = 200;
const CHART_BARS = 40;

function columnsAt({ columns }: Table, keys: readonly string[]): { at: number; column: Column }[] {
  return keys.map((key) => {
    const at = columns.findIndex((column) => column.key === key);
    if (at === -1) {
      throw new BadQuestion(`The result has no column "${key}". It has: ${columns.map((c) => c.key).join(", ")}.`);
    }
    return { at, column: columns[at]! };
  });
}

export function tableBlock({ id, table }: Result, title: string, keys = table.columns.map((c) => c.key)): Block {
  const picked = columnsAt(table, keys);
  return {
    kind: "table",
    resultId: id,
    title,
    columns: picked.map(({ column }) => ({ label: column.label, numeric: isNumeric(column.kind) })),
    rows: table.rows.slice(0, TABLE_ROWS).map((row) => ({
      cells: picked.map(({ at, column }) => shown(column.kind, row.cells[at] ?? null)),
      opens: row.opens,
    })),
    total: table.rows.length,
  };
}

/** One bar per row: `labels` name it (joined when several) and `value` is its length; else the words and the first number. */
export function barsBlock(
  { id, table }: Result,
  title: string,
  labels = table.columns.filter(({ kind }) => !isNumeric(kind)).map(({ key }) => key),
  value = table.columns.find(({ kind, key }) => isNumeric(kind) && !labels.includes(key))?.key,
): Block {
  if (labels.length === 0 || value === undefined) throw new BadQuestion("Bars need `labels` and `value`.");
  const names = columnsAt(table, labels);
  const [measure] = columnsAt(table, [value]);
  if (measure === undefined || !isNumeric(measure.column.kind)) throw new BadQuestion(`"${value}" is not a number.`);
  const rows = table.rows.slice(0, CHART_BARS);
  const lengthOf = (row: (typeof rows)[number]) => Number(row.cells[measure.at] ?? 0);
  if (rows.some((row) => lengthOf(row) < 0)) throw new BadQuestion(`"${value}" goes below zero. Show a table.`);
  const longest = Math.max(...rows.map(lengthOf), 0);
  return {
    kind: "bars",
    resultId: id,
    title,
    bars: rows.map((row) => ({
      label: names.map(({ at, column }) => shown(column.kind, row.cells[at] ?? null) || "Not filled in").join(", "),
      value: shown(measure.column.kind, row.cells[measure.at] ?? null) || "0",
      percent: longest === 0 ? 0 : Math.round((lengthOf(row) * 100) / longest),
    })),
    total: table.rows.length,
  };
}

/** The most rows of a result the model reads; it asks for totals when there are more. */
const MODEL_ROWS = 60;

/** A result as the model reads it: named, with the same text the user would see. */
export const forModel = (name: string, { columns, rows, matched }: Table): string =>
  JSON.stringify({
    result: name,
    rows_in_all: rows.length,
    // A limit must not read as the count of all there is.
    ...(matched !== undefined && { matched_before_limit: matched }),
    ...(rows.length > MODEL_ROWS && { note: `Only the first ${MODEL_ROWS} rows are below. Use totals for figures.` }),
    columns: columns.map((column) => column.key),
    rows: rows.slice(0, MODEL_ROWS).map((row) => row.cells.map((cell, at) => shown(columns[at]?.kind ?? "text", cell))),
  });

/** Numbers stay numbers in Excel, as every export writes them (INV-68). */
function sheetCell(kind: Kind, value: Value): string | number | null {
  if (typeof value !== "number") return value === null ? null : shown(kind, value);
  if (kind === "qty") return qtyNumber(value as Qty);
  if (kind === "money" || kind === "rate") return moneyNumber(value as Money, precision(kind, value));
  return value;
}

const MIN_WIDTH = 12;
const MAX_WIDTH = 60;

/** The result as a workbook in the lists' layout: its sheet and rows, named by the title. */
export function workbook({ columns, rows }: Table, title: string) {
  const keys = columns.map((_, at) => `c${at}`);
  const width = (label: string, at: number) => {
    const longest = Math.max(label.length, ...rows.slice(0, 500).map((row) => String(row.cells[at] ?? "").length));
    return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, longest + 2));
  };
  return {
    fileName: `${fileSafe(title).replaceAll(/[<>:"|?*]/g, "_") || "Result"}.xlsx`,
    sheet: {
      name: TABLE.sheet,
      columns: columns.map(({ label }, at) => ({ key: keys[at]!, header: label, width: width(label, at) })),
      pageSetup: TABLE.pageSetup,
      headerStyle: TABLE.headerStyle,
      oddFooter: TABLE.oddFooter,
    },
    async *rows(): AsyncGenerator<SheetRow<string>> {
      for (const row of rows) {
        yield Object.fromEntries(keys.map((key, at) => [key, sheetCell(columns[at]!.kind, row.cells[at] ?? null)]));
      }
    },
  };
}
