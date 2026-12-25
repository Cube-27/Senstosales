// Page reading (SPEC-06 §4.1). The only module that touches HTML: it turns a page into plain cell text, and nothing
// in it is evaluated or fetched (C17). Everything else in the parser works on that text.
import { selectAll } from "css-select";
import type { AnyNode, Element } from "domhandler";
import { textContent } from "domutils";
import { parse } from "parse5";
import { adapter as treeAdapter } from "parse5-htmlparser2-tree-adapter";

/** Each `<table>` of a page (nested ones as their own entries), as its rows of cleaned cell text; comments dropped. */
export type Page = string[][][];

/** A label as printed and the value read for it. */
export type LabelHit = { label: string; value: string };

/** UTF-8, with U+FFFD for bytes that are not; never throws. */
export const decodePage = (bytes: Uint8Array): string => new TextDecoder("utf-8").decode(bytes);

/** Runs of whitespace, `&nbsp;` included (`\s` matches U+00A0), become one space; trimmed. */
const clean = (text: string): string => text.replace(/\s+/g, " ").trim();

const isElement = (node: AnyNode | null, ...names: string[]): node is Element =>
  node !== null && "name" in node && names.includes(node.name);

/** The table a row belongs to: the innermost one when tables nest. */
function tableOf(row: Element): AnyNode | null {
  let node: AnyNode | null = row.parent;
  while (node !== null && !isElement(node, "table")) node = node.parent;
  return node;
}

/** A cell's text, without its comments, scripts and styles. */
function cellText(node: AnyNode): string {
  if (isElement(node, "script", "style")) return "";
  return "children" in node ? node.children.map(cellText).join("") : textContent(node);
}

export function loadPage(html: string): Page {
  // Comments need no stripping: a commented-out table is not an element.
  const page = parse(html, { treeAdapter });
  return selectAll<AnyNode, Element>("table", page).map((table) =>
    selectAll<AnyNode, Element>("tr", table)
      .filter((row) => tableOf(row) === table)
      .map((row) => row.children.filter((cell) => isElement(cell, "td", "th")).map((cell) => clean(cellText(cell)))),
  );
}

/**
 * The value of the first cell whose whole text matches `label`: the cell to its right unless that is itself a label,
 * otherwise the cell below. An occurrence with a value wins over an earlier empty one.
 */
export function findByLabel(page: Page, label: RegExp, isLabel: (text: string) => boolean): LabelHit | undefined {
  let empty: LabelHit | undefined;
  for (const rows of page) {
    for (const [r, row] of rows.entries()) {
      for (const [c, text] of row.entries()) {
        if (!label.test(text)) continue;
        const value = valueBeside(row, rows[r + 1], c, isLabel);
        if (value !== "") return { label: text, value };
        empty ??= { label: text, value };
      }
    }
  }
  return empty;
}

/** The value of the label in cell `c` of `row`: the cell to its right unless that is a label, else the one below. */
function valueBeside(
  row: string[],
  below: string[] | undefined,
  c: number,
  isLabel: (text: string) => boolean,
): string {
  const right = row[c + 1];
  return right !== undefined && !isLabel(right) ? right : (below?.[c] ?? "");
}

/** A table row as header text -> cell text, the way a page row is kept as printed (A2-10). */
export const rowByHeader = (header: readonly string[], row: readonly string[]): Record<string, string> =>
  Object.fromEntries(header.map((label, i) => [label, row[i] ?? ""]));

/** Each column's index: the first header cell its pattern matches; a column the header lacks is left out. */
export function mapColumnsByHeader<K extends string>(
  header: readonly string[],
  columns: Record<K, RegExp>,
): Partial<Record<K, number>> {
  const map: Partial<Record<K, number>> = {};
  for (const [key, pattern] of Object.entries(columns) as [K, RegExp][]) {
    const index = header.findIndex((text) => pattern.test(text));
    if (index !== -1) map[key] = index;
  }
  return map;
}
