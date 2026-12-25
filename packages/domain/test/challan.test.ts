import { describe, expect, it } from "vite-plus/test";

import { citedInvoice } from "../src/index.ts";
import { date } from "./unwrap.ts";

// EC-47, D-0586: the invoice typed on the DC wins over the one made from it.
describe("citedInvoice", () => {
  const typed = { number: "75", date: date("2025-06-09") };
  const made = { number: "INV-7", date: date("2025-06-04") };
  const blank = { number: null, date: null };

  it.each([
    ["typed only", typed, null, typed],
    ["made only", blank, made, made],
    ["both", typed, made, typed],
    ["neither", blank, null, blank],
    // A typed number never takes the other invoice's date.
    ["typed without a date, and made", { number: "75", date: null }, made, { number: "75", date: null }],
    ["a typed date alone, and made", { number: null, date: typed.date }, made, { number: "INV-7", date: typed.date }],
    ["numbers alone", { number: null }, { number: "INV-7" }, { number: "INV-7", date: null }],
  ])("%s", (_name, onDc, own, expected) => {
    expect(citedInvoice(onDc, own)).toEqual(expected);
  });
});
