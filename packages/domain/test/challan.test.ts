import { describe, expect, it } from "vite-plus/test";

import { challanRemarks, citedInvoice, joinNotes, noteRemark } from "../src/index.ts";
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

// INV-116: remark 3 only with an Our Ref; the notes are 4 to 6, later ones joined onto 6.
describe("challanRemarks", () => {
  it.each<[string, string | null, string | null, [number, string][]]>([
    ["nothing filled in", null, null, []],
    ["a blank Our Ref and blank notes", " ", " \n\n ", []],
    ["an Our Ref", " REF-1 ", null, [[3, "Dimension Report REF-1"]]],
    ["one note", null, "A", [[4, "A"]]],
    [
      "three notes",
      "R",
      "A\n\nB\n \nC",
      [
        [3, "Dimension Report R"],
        [4, "A"],
        [5, "B"],
        [6, "C"],
      ],
    ],
    [
      "five notes",
      null,
      "A\n\nB\n\nC\n\nD\n\nE",
      [
        [4, "A"],
        [5, "B"],
        [6, "C  D  E"],
      ],
    ],
    ["a note of two lines", null, "A\nB", [[4, "A\nB"]]],
    [
      "blank lines in a row",
      null,
      "A\n\n\n\nB",
      [
        [4, "A"],
        [5, "B"],
      ],
    ],
  ])("%s", (_name, ourRef, remarks, expected) => {
    expect(challanRemarks({ ourRef, remarks }).map(({ no, text }) => [no, text])).toEqual(expected);
  });

  it("numbers the boxes being typed in the same way", () => {
    expect([0, 1, 2, 3, 4].map(noteRemark)).toEqual([4, 5, 6, 6, 6]);
  });
});

describe("joinNotes", () => {
  it.each([
    [["A", " ", " B "], "A\n\nB"],
    [["", " "], null],
    [[], null],
  ])("%j is stored as %j", (notes, stored) => {
    expect(joinNotes(notes)).toBe(stored);
  });
});
