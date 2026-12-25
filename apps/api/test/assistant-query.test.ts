// INV-122: the assistant's questions run here over plain rows, never as a query the model wrote. Figures are literal, and
// the integers are the stored units: 1000 is a quantity of 1, 100000 is ₹1.
import { describe, expect, it } from "vite-plus/test";

import { BadQuestion, type Field, type Question, type Row, run } from "../src/services/assistant/query.ts";
import { barsBlock, forModel, shown, tableBlock, workbook } from "../src/services/assistant/results.ts";

const FIELDS: Record<string, Field> = {
  invoice: { label: "Invoice", kind: "text" },
  buyer: { label: "Buyer", kind: "text" },
  day: { label: "Invoice date", kind: "date" },
  qty: { label: "Quantity", kind: "qty" },
  returned: { label: "Returned", kind: "qty" },
  total: { label: "Total", kind: "money" },
  late: { label: "Late", kind: "flag" },
};
const row = (
  invoice: string,
  buyer: string | null,
  day: string | null,
  qty: number,
  returned: number,
  total: number,
  orderId = "O1",
): Row => ({
  values: { invoice, buyer, day, qty, returned, total, late: qty > 2000 },
  opens: { kind: "invoice", id: `I${invoice}` },
  orderId,
});
const ROWS = [
  row("9", "Unit A", "2026-03-31", 1500, 500, 1_00000),
  row("10", "Unit B", "2026-04-01", 2500, 0, 2_50000),
  row("11", "unit a", "2026-04-20", 3000, 1000, 10_00000, "O2"),
  row("12", null, null, 0, 0, 0, "O2"),
];
const ask = (question: Omit<Question, "from">) =>
  run({ from: "invoices", ...question }, FIELDS, ["invoice", "total"], ROWS);
const cells = (question: Omit<Question, "from">) => ask(question).rows.map((r) => r.cells);

describe("filters", () => {
  const invoices = (where: Question["where"]) => cells({ where, columns: ["invoice"] }).flat();

  it.each([
    ["is", "buyer", "UNIT A", ["9", "11"]],
    ["is_not", "buyer", "Unit A", ["10", "12"]],
    ["contains", "any", "nit b", ["10"]],
    ["in", "invoice", ["9", "12"], ["9", "12"]],
    ["at_least", "day", "2026-04-01", ["10", "11"]],
    ["less_than", "day", "2026-04-01", ["9"]],
    ["more_than", "qty", "2.5", ["11"]],
    ["at_most", "total", 2.5, ["9", "10", "12"]],
    ["is", "late", true, ["10", "11"]],
    ["contains", "day", "2026-04", ["10", "11"]],
  ] as const)("%s on %s", (op, field, value, expected) => {
    expect(invoices([{ field, op, value: typeof value === "object" ? [...value] : value }])).toEqual(expected);
  });

  it("tells empty from filled in", () => {
    expect(invoices([{ field: "buyer", op: "empty" }])).toEqual(["12"]);
    expect(invoices([{ field: "buyer", op: "not_empty" }])).toEqual(["9", "10", "11"]);
  });
});

describe("lists", () => {
  it("shows the default columns, sorts numbers as numbers and keeps the first rows", () => {
    const table = ask({ sort: [{ by: "invoice", direction: "ascending" }], limit: 2 });
    expect(table.columns.map((c) => c.label)).toEqual(["Invoice", "Total"]);
    expect(table.rows).toEqual([
      { cells: ["9", 1_00000], opens: { kind: "invoice", id: "I9" } },
      { cells: ["10", 2_50000], opens: { kind: "invoice", id: "I10" } },
    ]);
  });

  it("sorts by a field the list does not show", () => {
    expect(cells({ columns: ["invoice"], sort: [{ by: "qty", direction: "descending" }] })).toEqual([
      ["11"],
      ["10"],
      ["9"],
      ["12"],
    ]);
  });
});

describe("totals", () => {
  it("adds, averages, counts and works out a percent over everything", () => {
    const totals: Question["totals"] = [
      { name: "Bills", fn: "count" },
      { name: "Buyers", fn: "count_distinct", field: "invoice" },
      { name: "Sum", fn: "sum", field: "total" },
      { name: "Average", fn: "average", field: "total" },
      { name: "First", fn: "smallest", field: "day" },
      { name: "Last", fn: "largest", field: "day" },
      { name: "Returned %", fn: "percent", field: "returned", of: "qty" },
    ];
    // 1 + 2.5 + 10 + 0 rupees; 1.5 returned of 7 is 21.4%.
    expect(cells({ totals })).toEqual([[4, 4, 13_50000, 3_37500, "2026-03-31", "2026-04-20", 21.4]]);
  });

  it("groups by month and by financial year, and filters and sorts on a total", () => {
    const sum = { name: "Sum", fn: "sum", field: "total" } as const;
    expect(
      cells({
        group_by: [{ field: "day", part: "month" }],
        totals: [sum],
        having: [{ field: "Sum", op: "more_than", value: 0 }],
        sort: [{ by: "Sum", direction: "descending" }],
      }),
    ).toEqual([
      ["2026-04", 12_50000],
      ["2026-03", 1_00000],
    ]);
    expect(cells({ group_by: [{ field: "day", part: "financial_year" }], totals: [sum] })).toEqual([
      ["2025-26", 1_00000],
      ["2026-27", 12_50000],
      [null, 0],
    ]);
  });

  it("opens the order that a group's rows share, and nothing when they differ", () => {
    const groups = ask({ group_by: [{ field: "late" }] });
    expect(groups.rows.map((r) => r.opens)).toEqual([null, null]);
    const where: Question["where"] = [{ field: "invoice", op: "in", value: ["9", "10"] }];
    expect(ask({ where, group_by: [{ field: "late" }] }).rows.map((r) => r.opens?.id)).toEqual(["I9", "I10"]);
    expect(ask({ where, group_by: [{ field: "day", part: "year" }] }).rows).toEqual([
      { cells: ["2026", 2], opens: { kind: "order", id: "O1" } },
    ]);
  });

  it("keeps one decimal in an average count, such as days", () => {
    const days = [3, 4, 4].map((n) => ({ ...ROWS[0]!, values: { days: n } }));
    const question: Question = { from: "receipts", totals: [{ name: "Days", fn: "average", field: "days" }] };
    expect(run(question, { days: { label: "Days", kind: "count" } }, ["days"], days).rows[0]?.cells).toEqual([3.7]);
    expect(shown("count", 3.7)).toBe("3.7");
  });

  it("counts documents once each, though their numbers repeat every year", () => {
    const again = [...ROWS, { ...ROWS[0]!, opens: { kind: "invoice" as const, id: "NEXT-YEAR" } }, ROWS[0]!];
    const totals: Question["totals"] = [
      { name: "Bills", fn: "count_records" },
      { name: "Numbers", fn: "count_distinct", field: "invoice" },
      { name: "Lines", fn: "count" },
    ];
    expect(run({ from: "invoices", totals }, FIELDS, [], again).rows[0]?.cells).toEqual([5, 4, 6]);
  });

  it("counts only the filled values of a named field", () => {
    expect(cells({ totals: [{ name: "With a buyer", fn: "count", field: "buyer" }] })).toEqual([[3]]);
  });

  it("gives each group's share of the rows and of a sum", () => {
    const totals: Question["totals"] = [
      { name: "Rows %", fn: "share" },
      { name: "Billed %", fn: "share", field: "total" },
    ];
    // 2 of 4 rows each; 12.5 of 13.5 rupees is 92.6%.
    expect(cells({ group_by: [{ field: "late" }], totals })).toEqual([
      [false, 50, 7.4],
      [true, 50, 92.6],
    ]);
  });

  it("puts empty values last in both directions, and says how many a limit left out", () => {
    const list = (direction: "ascending" | "descending") =>
      cells({ columns: ["invoice"], sort: [{ by: "day", direction }] });
    expect(list("ascending").flat()).toEqual(["9", "10", "11", "12"]);
    expect(list("descending").flat()).toEqual(["11", "10", "9", "12"]);
    expect(JSON.parse(forModel("r1", ask({ limit: 1 })))).toMatchObject({ rows_in_all: 1, matched_before_limit: 4 });
    expect(JSON.parse(forModel("r1", ask({ limit: 4 })))).not.toHaveProperty("matched_before_limit");
  });

  it("answers 0 when nothing matches", () => {
    const where: Question["where"] = [{ field: "buyer", op: "is", value: "nobody" }];
    expect(cells({ where, totals: [{ name: "Bills", fn: "count" }] })).toEqual([[0]]);
  });
});

describe("questions that cannot run say why", () => {
  it.each<[string, Omit<Question, "from">]>([
    ['No field "price"', { where: [{ field: "price", op: "empty" }] }],
    ["needs a value", { where: [{ field: "buyer", op: "is" }] }],
    ["Not a YYYY-MM-DD date", { where: [{ field: "day", op: "is", value: "01/04/2026" }] }],
    ["cannot be added up", { totals: [{ name: "x", fn: "sum", field: "buyer" }] }],
    ["needs `of`", { totals: [{ name: "x", fn: "percent", field: "qty", of: "total" }] }],
    ["is not a date", { group_by: [{ field: "buyer", part: "month" }] }],
    ['No column "Sum"', { group_by: [{ field: "buyer" }], sort: [{ by: "Sum", direction: "ascending" }] }],
    ["`any` works only", { where: [{ field: "any", op: "is_not", value: "Unit A" }] }],
    ["`any` works only", { where: [{ field: "any", op: "empty" }] }],
    ["`having` filters totals", { having: [{ field: "total", op: "more_than", value: 5 }] }],
    ["`columns` lists records", { columns: ["buyer"], group_by: [{ field: "buyer" }] }],
    ['called "buyer"', { group_by: [{ field: "buyer" }], totals: [{ name: "buyer", fn: "count" }] }],
    ["is not text", { where: [{ field: "qty", op: "contains", value: "5" }] }],
  ])("%s", (message, question) => {
    expect(() => ask(question)).toThrow(BadQuestion);
    expect(() => ask(question)).toThrow(message);
  });
});

describe("results as people see them", () => {
  const table = ask({
    group_by: [{ field: "day", part: "month" }],
    totals: [{ name: "Billed", fn: "sum", field: "total" }],
  });
  const result = { id: "R", table, title: "Billed" };

  it("prints each kind as the screens do", () => {
    expect(shown("qty", 1234_500)).toBe("1,234.5");
    expect(shown("money", 123456_00000)).toBe("₹1,23,456.00");
    expect(shown("rate", 719_27966)).toBe("₹719.27966");
    expect(shown("date", "2026-04-01")).toBe("01/04/2026");
    expect(shown("month", "2026-04")).toBe("Apr 2026");
    expect(shown("flag", false)).toBe("No");
    expect(shown("percent", 21.4)).toBe("21.4%");
    expect(shown("money", null)).toBe("");
  });

  it("fills a table and bars from the stored figures", () => {
    expect(tableBlock(result, "By month")).toMatchObject({
      columns: [
        { label: "Invoice date", numeric: false },
        { label: "Billed", numeric: true },
      ],
      rows: [{ cells: ["Mar 2026", "₹1.00"] }, { cells: ["Apr 2026", "₹12.50"] }, { cells: ["", "₹0.00"] }],
      total: 3,
    });
    expect(barsBlock(result, "By month", ["day"], "Billed")).toMatchObject({
      bars: [
        { label: "Mar 2026", value: "₹1.00", percent: 8 },
        { label: "Apr 2026", value: "₹12.50", percent: 100 },
        { label: "Not filled in", value: "₹0.00", percent: 0 },
      ],
    });
    expect(() => barsBlock(result, "By month", ["day"], "day")).toThrow("is not a number");
  });

  it("keeps one date cut two ways apart, each under its own name", () => {
    const both = ask({
      group_by: [
        { field: "day", part: "financial_year" },
        { field: "day", part: "month" },
      ],
      where: [{ field: "invoice", op: "is", value: "9" }],
    });
    expect(tableBlock({ id: "R", table: both, title: "" }, "")).toMatchObject({
      columns: [{ label: "Invoice date (financial year)" }, { label: "Invoice date (month)" }, { label: "Records" }],
      rows: [{ cells: ["2025-26", "Mar 2026", "1"] }],
    });
  });

  it("refuses bars for a figure below zero, which has no length", () => {
    const below = { ...table, rows: [{ cells: ["2026-03", -5_00000], opens: null }] };
    expect(() => barsBlock({ ...result, table: below }, "", ["day"], "Billed")).toThrow("goes below zero");
  });

  it("gives the model the first 60 rows and says there are more", () => {
    const many = { ...table, rows: Array.from({ length: 61 }, () => table.rows[0]!) };
    const read = JSON.parse(forModel("r1", many)) as { rows_in_all: number; rows: unknown[]; note: string };
    expect(read).toMatchObject({ result: "r1", rows_in_all: 61, note: expect.stringContaining("first 60") });
    expect(read.rows).toHaveLength(60);
  });

  it("writes numbers as numbers in Excel, under a safe file name", async () => {
    const file = workbook(table, 'Bills: April/May "26"');
    expect(file.fileName).toBe("Bills_ April_May _26_.xlsx");
    const written = [];
    for await (const line of file.rows()) written.push(line);
    expect(written.slice(0, 2)).toEqual([
      { c0: "Mar 2026", c1: 1 },
      { c0: "Apr 2026", c1: 12.5 },
    ]);
  });
});
