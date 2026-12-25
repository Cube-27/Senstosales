// The assistant's search and totals (INV-122): a question the model fills in as data, run here over plain rows. The model
// never writes a query of its own (CLAUDE.md §2) and never adds up a figure; sums stay on the domain's integers (C3).
import {
  fyOf,
  type IsoDate,
  meanOf,
  meanTenths,
  type Money,
  parseIsoDate,
  parseMoney,
  parseQty,
  type Qty,
  type Result,
  shareTenths,
  sumMoney,
  sumQty,
} from "@senstosales/domain";
import { z } from "zod";

import { byNumber } from "../paging.ts";

export type Kind = "text" | "count" | "qty" | "money" | "rate" | "date" | "month" | "flag" | "percent";
export type Value = string | number | boolean | null;

export interface Field {
  readonly label: string;
  readonly kind: Kind;
  /** What the model must know to use the field rightly. */
  readonly note?: string;
}

/** The record a row opens in the app. */
export interface Opens {
  readonly kind: "order" | "receipt" | "challan" | "invoice";
  readonly id: string;
}

export interface Row {
  readonly values: Readonly<Record<string, Value>>;
  readonly opens: Opens | null;
  /** The order it belongs to, which a group of its rows opens when they share it. */
  readonly orderId: string | null;
}

export interface Column extends Field {
  readonly key: string;
}

export interface Table {
  readonly columns: readonly Column[];
  readonly rows: readonly { readonly cells: readonly Value[]; readonly opens: Opens | null }[];
  /** How many rows there were, when a limit left some out. */
  readonly matched?: number;
}

const zFilter = z.strictObject({
  field: z.string().describe("A field of the dataset, or `any` to look in all its text fields."),
  op: z.enum(["is", "is_not", "contains", "in", "less_than", "at_most", "more_than", "at_least", "empty", "not_empty"]),
  value: z
    .union([z.string(), z.number(), z.boolean(), z.array(z.string())])
    .optional()
    .describe("Dates as YYYY-MM-DD; a list for `in`; left out for `empty` and `not_empty`."),
});

export const zQuestion = z.strictObject({
  from: z.string().describe("The dataset."),
  where: z.array(zFilter).optional().describe("Every filter must hold."),
  columns: z.array(z.string()).optional().describe("Fields to list, one row per record. Leave out when totalling."),
  group_by: z
    .array(z.strictObject({ field: z.string(), part: z.enum(["day", "month", "year", "financial_year"]).optional() }))
    .optional()
    .describe("One result row per distinct value; `part` cuts a date field. Leave out for one overall total."),
  totals: z
    .array(
      z.strictObject({
        name: z.string().describe("Short plain column name, for example `Total billed`."),
        fn: z
          .enum([
            "count",
            "count_records",
            "count_distinct",
            "sum",
            "average",
            "smallest",
            "largest",
            "percent",
            "share",
          ])
          .describe(
            "`count` is rows, or rows where `field` is filled in. `count_records` is the different orders, receipts, challans or invoices the rows belong to; use it to count documents. `share` is this group's percent of all the groups together, of the sum of `field` or else of the rows.",
          ),
        field: z.string().optional().describe("Needed by every function except `count`, `count_records` and `share`."),
        of: z.string().optional().describe("For `percent`: the field whose sum is the 100%."),
      }),
    )
    .optional(),
  having: z.array(zFilter).optional().describe("Filters on the totals, by their names."),
  sort: z
    .array(z.strictObject({ by: z.string(), direction: z.enum(["ascending", "descending"]) }))
    .optional()
    .describe("By field name or total name. Groups by date come oldest first without it."),
  limit: z.int().min(1).max(5000).optional().describe("Keep only the first rows, for a top 10."),
});

export type Question = z.infer<typeof zQuestion>;
type Filter = z.infer<typeof zFilter>;
type Total = NonNullable<Question["totals"]>[number];

/** A question that cannot run; the message goes back to the model, which corrects it. */
export class BadQuestion extends Error {}

const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) throw new BadQuestion(result.error);
  return result.value;
};

/** A filter's value in the field's own units: `"2.5"` for a quantity is `2500`. */
function parsed(kind: Kind, value: string | number | boolean): Value {
  const text = String(value).trim();
  switch (kind) {
    case "qty":
      return unwrap(parseQty(text));
    case "money":
    case "rate":
      return unwrap(parseMoney(text));
    case "date":
      return unwrap(parseIsoDate(text));
    case "count":
    case "percent": {
      const number = Number(text);
      if (text === "" || Number.isNaN(number)) throw new BadQuestion(`Not a number: "${text}"`);
      return number;
    }
    case "flag":
      return /^(true|yes)$/i.test(text);
    case "text":
    case "month":
      return text.toLowerCase();
  }
}

/** Compares two values of one field; documents numbers compare as numbers, and nothing sorts before something. */
function compare(a: Value, b: Value): number {
  if (a === null || b === null) return Number(a !== null) - Number(b !== null);
  return typeof a === "string" && typeof b === "string" ? byNumber(a, b) : Number(a) - Number(b);
}

const lower = (value: Value): Value => (typeof value === "string" ? value.toLowerCase() : value);

type Test = (value: Value) => boolean;

/** The filter as a test of one value; an empty value passes only `empty`, `is_not` and nothing else. */
function testOf({ op, value, field }: Filter, kind: Kind): Test {
  if (op === "empty") return (v) => v === null || v === "";
  if (op === "not_empty") return (v) => v !== null && v !== "";
  if (value === undefined) throw new BadQuestion(`The filter on ${field} needs a value.`);
  if (op === "contains") {
    if (kind !== "text" && kind !== "date")
      throw new BadQuestion(`${field} is not text, so \`contains\` cannot be used.`);
    const text = String(value).trim().toLowerCase();
    return (v) => v !== null && String(v).toLowerCase().includes(text);
  }
  const wanted = [value].flat().map((v) => parsed(kind, v));
  if (op === "is" || op === "in") return (v) => wanted.includes(lower(v));
  if (op === "is_not") return (v) => !wanted.includes(lower(v));
  const to = wanted[0] ?? null;
  const holds = {
    less_than: (c: number) => c < 0,
    at_most: (c: number) => c <= 0,
    more_than: (c: number) => c > 0,
    at_least: (c: number) => c >= 0,
  }[op];
  return (v) => v !== null && holds(compare(v, to));
}

export type Fields = Readonly<Record<string, Field>>;

function fieldOf(fields: Fields, name: string): Field {
  const field = Object.hasOwn(fields, name) ? fields[name] : undefined;
  if (field === undefined) throw new BadQuestion(`No field "${name}". Use one of: ${Object.keys(fields).join(", ")}.`);
  return field;
}

/** The tests that make sense of "some text field". "No field is" and "some field is empty" would pass nearly every row. */
const ANY_OPS: ReadonlySet<Filter["op"]> = new Set(["contains", "is", "in"]);

function filtered(fields: Fields, rows: readonly Row[], filters: readonly Filter[]): readonly Row[] {
  const textFields = Object.keys(fields).filter((name) => fields[name]?.kind === "text");
  const tests = filters.map((filter) => {
    if (filter.field !== "any") {
      const test = testOf(filter, fieldOf(fields, filter.field).kind);
      return (row: Row) => test(row.values[filter.field] ?? null);
    }
    if (!ANY_OPS.has(filter.op))
      throw new BadQuestion("`any` works only with `contains`, `is` and `in`. Name the field.");
    const test = testOf(filter, "text");
    return (row: Row) => textFields.some((name) => test(row.values[name] ?? null));
  });
  return rows.filter((row) => tests.every((test) => test(row)));
}

const DATE_PARTS = {
  day: (date: string) => date,
  month: (date: string) => date.slice(0, 7),
  year: (date: string) => date.slice(0, 4),
  financial_year: (date: string) => fyOf(date as IsoDate),
};

const PART_KINDS = { day: "date", month: "month", year: "text", financial_year: "text" } as const;

type Group = NonNullable<Question["group_by"]>[number];

function groupColumn(fields: Fields, { field: name, part }: Group) {
  const field = fieldOf(fields, name);
  if (part === undefined) return { column: { ...field, key: name }, of: (row: Row) => row.values[name] ?? null };
  if (field.kind !== "date") throw new BadQuestion(`${name} is not a date, so it has no ${part}.`);
  const cut = DATE_PARTS[part];
  return {
    column: { ...field, key: name, kind: PART_KINDS[part] },
    of: (row: Row) => {
      const date = row.values[name];
      return typeof date === "string" ? cut(date) : null;
    },
  };
}

/** The sum of one field's values; money and quantities add as the domain's integers. */
function sumOf(kind: Kind, values: readonly number[]): number {
  if (kind === "money") return sumMoney(values as Money[]);
  if (kind === "qty") return sumQty(values as Qty[]);
  return values.reduce((total, value) => total + value, 0);
}

const SUMMED: ReadonlySet<Kind> = new Set(["count", "qty", "money"]);
const numbers = (rows: readonly Row[], name: string) =>
  rows.map((row) => row.values[name]).filter((value) => typeof value === "number");

/** The document a row belongs to; a row of none stands for itself. */
const recordOf = (row: Row): unknown => row.opens?.id ?? row;

/** How a total is worked out from a group's rows, and the kind of figure it gives. */
interface Measure {
  readonly kind: Kind;
  of(rows: readonly Row[]): Value;
}

/** A figure the domain gives in whole tenths, as the table shows it. */
const decimal = (tenths: number | null): number | null => (tenths === null ? null : tenths / 10);

/** Totals that need no field. */
function rowMeasure({ fn, field }: Total, every: readonly Row[]): Measure | null {
  if (fn === "count_records") return { kind: "count", of: (rows) => new Set(rows.map(recordOf)).size };
  if (field !== undefined) return null;
  if (fn === "count") return { kind: "count", of: (rows) => rows.length };
  return fn === "share" ? { kind: "percent", of: (rows) => decimal(shareTenths(rows.length, every.length)) } : null;
}

/** Totals of any field's values, whatever its kind; empty ones do not count. */
function valueMeasure({ fn }: Total, name: string, kind: Kind): Measure | null {
  const values = (rows: readonly Row[]) => rows.map((row) => row.values[name] ?? null).filter((v) => v !== null);
  if (fn === "count") return { kind: "count", of: (rows) => values(rows).length };
  if (fn === "count_distinct") return { kind: "count", of: (rows) => new Set(values(rows)).size };
  if (fn !== "smallest" && fn !== "largest") return null;
  const sign = fn === "smallest" ? 1 : -1;
  const better = (best: Value, value: Value) => (best === null || sign * compare(value, best) < 0 ? value : best);
  return { kind, of: (rows) => values(rows).reduce<Value>((best, value) => better(best, value), null) };
}

/** Totals that add a field up. */
function sumMeasure(fields: Fields, { name, fn, of }: Total, field: string, every: readonly Row[]): Measure {
  const { kind } = fieldOf(fields, field);
  if (fn === "average" && (SUMMED.has(kind) || kind === "rate")) {
    return {
      kind,
      of(rows) {
        const all = numbers(rows, field);
        const total = sumOf(kind, all);
        return kind === "count" ? decimal(meanTenths(total, all.length)) : meanOf(total, all.length);
      },
    };
  }
  if (!SUMMED.has(kind)) throw new BadQuestion(`${field} cannot be added up or averaged.`);
  const sum = (rows: readonly Row[], of = field) => sumOf(kind, numbers(rows, of));
  if (fn === "sum") return { kind, of: (rows) => sum(rows) };
  if (fn === "share") {
    const whole = sum(every);
    return { kind: "percent", of: (rows) => decimal(shareTenths(sum(rows), whole)) };
  }
  if (of === undefined || fieldOf(fields, of).kind !== kind) {
    throw new BadQuestion(`The percent "${name}" needs \`of\`, a field of the same kind as ${field}.`);
  }
  return { kind: "percent", of: (rows) => decimal(shareTenths(sum(rows), sum(rows, of))) };
}

/** A total's column; `every` is the rows of all the groups. */
function totalColumn(fields: Fields, total: Total, every: readonly Row[]) {
  const { name, field } = total;
  const measureOf = (): Measure => {
    const plain = rowMeasure(total, every);
    if (plain !== null) return plain;
    if (field === undefined) throw new BadQuestion(`The total "${name}" needs a field.`);
    return valueMeasure(total, field, fieldOf(fields, field).kind) ?? sumMeasure(fields, total, field, every);
  };
  const { kind, of } = measureOf();
  const column: Column = { key: name, label: name, kind };
  return { column, of };
}

/** What a group of rows opens: the record or the order that every row shares. */
function sharedOpens(rows: readonly Row[]): Opens | null {
  const [first] = rows;
  if (first === undefined) return null;
  if (first.opens !== null && rows.every((row) => row.opens?.id === first.opens?.id)) return first.opens;
  if (first.orderId === null || rows.some((row) => row.orderId !== first.orderId)) return null;
  return { kind: "order", id: first.orderId };
}

function grouped(fields: Fields, rows: readonly Row[], { group_by = [], totals = [] }: Question): Table {
  const groups = group_by.map((group) => {
    const { column, of } = groupColumn(fields, group);
    // One date cut two ways, such as by year and by month, needs a name for each.
    const twice = group_by.filter(({ field }) => field === group.field).length > 1;
    if (!twice || group.part === undefined) return { column, of };
    const part = group.part.replace("_", " ");
    return { column: { ...column, key: `${group.field}_${group.part}`, label: `${column.label} (${part})` }, of };
  });
  // Groups without totals still say how many records each holds.
  const sums = (totals.length > 0 ? totals : [{ name: "Records", fn: "count" as const }]).map((total) =>
    totalColumn(fields, total, rows),
  );
  const columns = [...groups.map((g) => g.column), ...sums.map((s) => s.column)];
  const same = columns.find(({ key }, at) => columns.findIndex((column) => column.key === key) !== at);
  if (same !== undefined) throw new BadQuestion(`Two columns are called "${same.key}". Give each its own name.`);
  const byKey = new Map<string, { keys: Value[]; rows: Row[] }>();
  // One overall total has a row even when nothing matched: its count is 0.
  if (groups.length === 0) byKey.set("[]", { keys: [], rows: [] });
  for (const row of rows) {
    const keys = groups.map((group) => group.of(row));
    const key = JSON.stringify(keys);
    const group = byKey.get(key);
    if (group) group.rows.push(row);
    else byKey.set(key, { keys, rows: [row] });
  }
  return {
    columns,
    rows: [...byKey.values()].map((group) => ({
      cells: [...group.keys, ...sums.map((sum) => sum.of(group.rows))],
      opens: groups.length === 0 ? null : sharedOpens(group.rows),
    })),
  };
}

const listed = (fields: Fields, rows: readonly Row[], names: readonly string[]): Table => ({
  columns: names.map((name) => ({ ...fieldOf(fields, name), key: name })),
  rows: rows.map((row) => ({ cells: names.map((name) => row.values[name] ?? null), opens: row.opens })),
});

function columnAt(table: Table, name: string): number {
  const at = table.columns.findIndex((column) => column.key === name);
  if (at === -1) {
    throw new BadQuestion(`No column "${name}" to use. Use one of: ${table.columns.map((c) => c.key).join(", ")}.`);
  }
  return at;
}

function having(table: Table, filters: readonly Filter[]): Table {
  const tests = filters.map((filter) => {
    const at = columnAt(table, filter.field);
    return { at, test: testOf(filter, table.columns[at]!.kind) };
  });
  return { ...table, rows: table.rows.filter((row) => tests.every(({ at, test }) => test(row.cells[at] ?? null))) };
}

function sorted(table: Table, sort: NonNullable<Question["sort"]>): Table {
  const keys = sort.map(({ by, direction }) => ({
    at: columnAt(table, by),
    sign: direction === "descending" ? -1 : 1,
  }));
  const order = (a: Table["rows"][number], b: Table["rows"][number]) => {
    for (const { at, sign } of keys) {
      const [x, y] = [a.cells[at] ?? null, b.cells[at] ?? null];
      const by = compare(x, y);
      // Nothing comes last either way: the oldest order is not one without a date.
      if (by !== 0) return x === null || y === null ? -by : sign * by;
    }
    return 0;
  };
  return { ...table, rows: table.rows.toSorted(order) };
}

/** One row per record. A list may sort by a field it does not show. */
function list(question: Question, fields: Fields, defaults: readonly string[], rows: readonly Row[]): Table {
  const { columns = [], sort = [] } = question;
  if (question.having?.length) throw new BadQuestion("`having` filters totals. Filter records with `where`.");
  const shown = columns.length > 0 ? columns : defaults;
  const extra = sort.map(({ by }) => by).filter((by) => !shown.includes(by));
  const table = sorted(listed(fields, rows, [...shown, ...extra]), sort);
  return { columns: table.columns.slice(0, shown.length), rows: table.rows };
}

/** Dates and months read in order when the question names none. */
const oldestFirst = ({ columns }: Table): NonNullable<Question["sort"]> =>
  columns
    .filter(({ kind }) => kind === "date" || kind === "month")
    .slice(0, 1)
    .map(({ key }) => ({ by: key, direction: "ascending" }));

/** One row per group, or one for everything. */
function totalled(question: Question, fields: Fields, rows: readonly Row[]): Table {
  if (question.columns?.length) {
    throw new BadQuestion("`columns` lists records, so it cannot go with `group_by` or `totals`. Leave it out.");
  }
  const table = having(grouped(fields, rows, question), question.having ?? []);
  return sorted(table, question.sort ?? oldestFirst(table));
}

/** Answers `question` over a dataset's rows; `defaults` are the columns of a plain list. */
export function run(question: Question, fields: Fields, defaults: readonly string[], all: readonly Row[]): Table {
  const { where = [], group_by = [], totals = [], limit } = question;
  const rows = filtered(fields, all, where);
  const adds = group_by.length > 0 || totals.length > 0;
  return firstRows(adds ? totalled(question, fields, rows) : list(question, fields, defaults, rows), limit);
}

const firstRows = ({ columns, rows }: Table, limit = rows.length): Table => ({
  columns,
  rows: rows.slice(0, limit).map((row) => ({ ...row, cells: row.cells.slice(0, columns.length) })),
  ...(rows.length > limit && { matched: rows.length }),
});
