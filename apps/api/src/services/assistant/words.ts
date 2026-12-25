// The figures in an answer's words (INV-122): put in by the app where it can, and checked against what the tools gave where
// the model wrote them.
import { fmtCount } from "@senstosales/schemas";

import type { Table } from "./query.ts";
import { shown } from "./results.ts";

const AMOUNT = /₹\s?\d[\d,]*(?:\.\d+)?/g;

const numbersIn = (text: string): number[] =>
  (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((digits) => Number(digits.replaceAll(",", "")));

/** `₹20,716,752.85` -> `₹2,07,16,752.85`: the model at times groups an amount's digits the Western way. */
export const indianAmounts = (text: string): string =>
  text.replaceAll(/₹\s?(\d[\d,]*\d)/g, (_, digits: string) => `₹${fmtCount(Number(digits.replaceAll(",", "")))}`);

/** The rupee amounts in `text` that `known`, all that was looked up or asked, does not have. */
export function unknownAmounts(text: string, known: string): string[] {
  const numbers = new Set(numbersIn(known));
  return (text.match(AMOUNT) ?? []).filter((amount) => numbersIn(amount).some((number) => !numbers.has(number)));
}

const PLACEHOLDER = /\{([^{}]+)\}/g;

/**
 * `say` with its placeholders filled from the result: `{rows}` is how many rows there are, any other its first row's
 * value. Null when the model must look at the result instead: nothing was found, a figure is missing or zero, a limit
 * hides how many there are, or `say` has a number of its own that `known` does not.
 */
export function filledIn(say: string, table: Table, known: string): string | null {
  const [first] = table.rows;
  if (first === undefined) return null;
  const numbers = new Set(numbersIn(known));
  if (numbersIn(say.replaceAll(PLACEHOLDER, "")).some((number) => !numbers.has(number))) return null;
  let whole = true;
  const text = say.replaceAll(PLACEHOLDER, (_, name: string) => {
    if (name === "rows") {
      if (table.matched !== undefined) whole = false;
      return fmtCount(table.rows.length);
    }
    const at = table.columns.findIndex(({ key }) => key === name);
    const value = first.cells[at] ?? null;
    if (value === null || value === "" || value === 0) whole = false;
    return shown(table.columns[at]?.kind ?? "text", value);
  });
  return whole ? text : null;
}
