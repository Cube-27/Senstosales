// The summary workbooks (SPEC-13 §2): pending items (legacy "Items Summary") and the daily dispatch summary, which
// share a layout, streamed (INV-99): the catalog's heading, the table header, one row per item as it arrives, the
// TOTAL row, the summary's footer line if it has one, and a print area ending at the last row.
import type ExcelJS from "exceljs";

import { departmentCell, numberCell } from "../layout.ts";
import { EXPORTS, type SummaryExtras } from "../reports/catalog.ts";
import type { Row } from "./sheet.ts";
import { addStreamedSheet, workbookChunks } from "./xlsx.ts";

const SUMMARY = EXPORTS.pending;
type Key = (typeof SUMMARY.columns)[number]["key"];
type Style = keyof typeof SUMMARY.styles;

/** The texts the catalog's heading names in `<…>`, keyed by that name. */
export type SummaryHeading = Record<string, string>;

/** The TOTAL row's quantity (a number, or text with the units) and packets. */
export interface SummaryTotal {
  qty: string | number;
  packets: number;
}

/** The last column's letter: the table has fewer than 27 columns. */
const LAST_COLUMN = String.fromCodePoint(64 + SUMMARY.columns.length);

/** A styled cell; an empty string is a styled blank, as legacy's writer stored it. */
function put(cell: ExcelJS.Cell, value: string | number, style: Style) {
  cell.value = value === "" ? null : value;
  cell.style = SUMMARY.styles[style];
}

/** `text` with each `<name>` replaced by that heading text. */
const filled = (text: string, heading: SummaryHeading) =>
  text.replaceAll(/<([^<>]+)>/g, (_, name: string) => heading[name] ?? "");

function writeHeading(ws: ExcelJS.Worksheet, heading: SummaryHeading) {
  for (const { cell, text, style, ...rest } of SUMMARY.heading) {
    if ("merge" in rest) ws.mergeCells(rest.merge);
    put(ws.getCell(cell), filled(text, heading), style);
  }
  const header = ws.getRow(SUMMARY.headerRow);
  SUMMARY.columns.forEach((c, i) => put(header.getCell(i + 1), c.header, "th"));
  for (let r = 1; r <= SUMMARY.headerRow; r++) ws.getRow(r).commit();
}

/** The TOTAL row: the label over the first two columns, the quantity and packets under theirs, the rest blank. */
function writeTotal(ws: ExcelJS.Worksheet, r: number, { qty, packets }: SummaryTotal) {
  ws.mergeCells(r, 1, r, 2);
  const row = ws.getRow(r);
  put(row.getCell(1), SUMMARY.total.label, "totalLabel");
  const values: Partial<Record<Key, string | number>> = { qty, packets };
  SUMMARY.columns.forEach((c, i) => {
    if (i >= 2) put(row.getCell(i + 1), values[c.key] ?? "", "totalCell");
  });
  row.commit();
}

/** A row's cell value: digit-only text in the number and department columns as a number. */
function cellValue(extras: SummaryExtras, key: Key, value: string | number): string | number {
  if (typeof value !== "string") return value;
  if (key === extras.departmentColumn) return departmentCell(value);
  return extras.numberColumns.includes(key) ? numberCell(value) : value;
}

/**
 * The workbook as chunks. `total` is read once the rows are done, so the caller can add them up as they pass. Every
 * cell of a row is written, an empty string for a missing value, as legacy did.
 */
export function summaryChunks(
  extras: SummaryExtras,
  heading: SummaryHeading,
  rows: AsyncIterable<Row<Key>>,
  total: () => SummaryTotal,
): AsyncGenerator<Uint8Array> {
  return workbookChunks(async (workbook, pace) => {
    const ws = addStreamedSheet(workbook, SUMMARY.sheet, { pageSetup: SUMMARY.pageSetup });
    ws.columns = SUMMARY.columns.map((c) => ({ width: c.width }));
    writeHeading(ws, heading);
    let r = SUMMARY.headerRow;
    for await (const values of rows) {
      r += 1;
      const row = ws.getRow(r);
      SUMMARY.columns.forEach((c, i) =>
        put(
          row.getCell(i + 1),
          cellValue(extras, c.key, values[c.key] ?? ""),
          c.key === SUMMARY.leftColumn ? "cellLeft" : "cell",
        ),
      );
      row.commit();
      if (await pace()) return;
    }
    r += 1;
    writeTotal(ws, r, total());
    const { footer } = extras;
    if (footer !== null) {
      r += 1;
      const row = ws.getRow(r);
      const column = SUMMARY.columns.findIndex((c) => c.key === footer.column) + 1;
      put(row.getCell(column), filled(footer.text, heading), footer.style);
      row.commit();
    }
    ws.pageSetup.printArea = `A1:${LAST_COLUMN}${r}`;
    ws.commit();
  });
}
