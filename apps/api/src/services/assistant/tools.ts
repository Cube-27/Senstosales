// The assistant's tools (INV-122): a fixed list whose inputs are checked here before anything runs. Every one only reads;
// `show`, `download` and `open` add to the answer the user sees.
import type { Db } from "@senstosales/db";
import type { IsoDate } from "@senstosales/domain";
import { type RouteOutput, routes, zScreen } from "@senstosales/schemas";
import { z } from "zod";

import { newId } from "../../ids.ts";
import type { ToolCall, ToolResult, ToolSpec } from "../../ports/assistant.ts";
import { closeNumbers } from "./close-numbers.ts";
import { DATASETS } from "./datasets.ts";
import {
  BadQuestion,
  type Opens,
  type Question,
  type Row,
  run as runQuestion,
  type Table,
  zQuestion,
} from "./query.ts";
import { barsBlock, forModel, type Result, tableBlock } from "./results.ts";

export type Answer = NonNullable<RouteOutput<"assistant.ask">["answer"]>;
type OfferedFile = Answer["files"][number];

/** What the tools read, beside the datasets: one record in full, as its screen shows it. */
export interface RecordReaders {
  readonly order: (id: string) => Promise<RouteOutput<"po.detail">>;
  readonly receipt: (id: string) => Promise<RouteOutput<"srv.detail">>;
  readonly challan: (id: string) => Promise<RouteOutput<"dc.detail">>;
  readonly invoice: (id: string) => Promise<RouteOutput<"invoice.detail">>;
}

/** What one conversation has gathered: its results by name, and the answer being put together. */
export interface Desk {
  readonly today: IsoDate;
  readonly results: Map<string, Result>;
  answer: Answer;
  /** The answer the model wrote before seeing its result, for the app to fill in. */
  draft: { readonly say: string; readonly table: Table; readonly question: Question } | null;
}

export const emptyAnswer = (): Answer => ({ text: "", blocks: [], files: [], open: null });

const zRecord = {
  kind: z.enum(["order", "receipt", "challan", "invoice"]),
  number: z.string().describe("The document's own number."),
  financial_year: z
    .string()
    .optional()
    .describe("Such as 2025-26, when the same challan or invoice number exists in two years."),
};

const zRecordInput = z.strictObject(zRecord);
const SHOW = {
  title: z.string().describe("A short title in the language of the question."),
  as: z.enum(["table", "bars"]),
  columns: z.array(z.string()).optional().describe("For a table: which columns, in order. All when left out."),
  labels: z
    .array(z.string())
    .optional()
    .describe("For bars: the columns that name each bar. The groups when left out."),
  value: z.string().optional().describe("For bars: the number column. The first when left out."),
};
const zShow = z.strictObject({ result: z.string().describe("A result's name from `query`, such as r1."), ...SHOW });
const zShown = z.strictObject(SHOW);
const zQuery = zQuestion.extend({
  show: zShown.optional().describe("Puts this result on the person's screen, when it is the answer."),
  say: z
    .string()
    .optional()
    .describe("The whole answer, when this query settles it, with {column name} in place of each figure."),
});

/** Totals that can be told before they are seen. An average or a share needs a look at what it rests on. */
const TOLD_UNSEEN: ReadonlySet<string> = new Set([
  "count",
  "count_records",
  "count_distinct",
  "sum",
  "smallest",
  "largest",
]);
const REPORTS = {
  order_register: "Order register",
  challan_register: "Challan register",
  invoice_register: "Invoice register",
  pending_report: "Pending items",
  reconciliation_report: "Order, sent and received report",
  dispatch_report: "Daily dispatch summary",
  delivery_report: "Delivery schedule",
} as const;
const DOCUMENTS = { challan: "Challan", certificate: "Guarantee certificate", invoice: "Invoice" } as const;
const zDownload = z.strictObject({
  file: z.enum(["result", "challan", "certificate", "invoice", ...Object.keys(REPORTS)] as [string, ...string[]]),
  result: z.string().optional().describe("For `result`: its name, such as r1."),
  title: z.string().optional().describe("For `result`: the file's name, without .xlsx."),
  number: z.string().optional().describe("For a challan, certificate (by its challan number) or invoice."),
  financial_year: zRecord.financial_year,
  from: z.iso.date().optional().describe("First date, for a register or report."),
  to: z.iso.date().optional(),
});
const zOpen = z.strictObject({
  record: zRecordInput.optional(),
  screen: zScreen.optional(),
});

/** Where each kind's number, financial year and id are found. */
const RECORDS = {
  order: { dataset: "orders", field: "order", fy: null },
  receipt: { dataset: "receipt_lines", field: "receipt", fy: "financial_year" },
  challan: { dataset: "challans", field: "challan", fy: "financial_year" },
  invoice: { dataset: "invoices", field: "invoice", fy: "financial_year" },
} as const;

/** Adds `item` to an answer's list, in place of an earlier one of the same name: the model may do a step again. */
function put<T>(list: T[], item: T, name: (item: T) => string): void {
  const at = list.findIndex((one) => name(one) === name(item));
  if (at === -1) list.push(item);
  else list[at] = item;
}

function show(desk: Desk, result: Result, { title, as, columns, labels, value }: z.infer<typeof zShown>): void {
  result.title = title;
  const block = as === "table" ? tableBlock(result, title, columns) : barsBlock(result, title, labels, value);
  put(desk.answer.blocks, block, (one) => one.title);
}

/** The tools that add to the answer and look nothing up. */
const FINISHING: ReadonlySet<string> = new Set(["show", "download", "open"]);

function resultOf(desk: Desk, name: string | undefined): Result {
  const result = desk.results.get(name ?? "");
  if (result === undefined) throw new BadQuestion(`No result "${name ?? ""}". Run \`query\` first.`);
  return result;
}

/** The most of a record the model reads: an order of a few hundred items fits. */
const RECORD_CHARS = 60_000;

export interface ToolDeps {
  readonly db: Db;
  readonly records: RecordReaders;
}

export function assistantTools({ db, records }: ToolDeps) {
  const rowsOf = (name: string, today: IsoDate) => {
    const dataset = Object.hasOwn(DATASETS, name) ? DATASETS[name] : undefined;
    if (dataset === undefined) {
      throw new BadQuestion(`No dataset "${name}". Use one of: ${Object.keys(DATASETS).join(", ")}.`);
    }
    return dataset.load(db, today).then((rows) => ({ dataset, rows }));
  };

  /** The one record with this number; otherwise the message names the close ones or the years to choose from. */
  async function find({ kind, number, financial_year }: z.infer<typeof zRecordInput>, today: IsoDate): Promise<Opens> {
    const { dataset, field, fy } = RECORDS[kind];
    const { rows } = await rowsOf(dataset, today);
    const wanted = number.trim().toLowerCase();
    const numberOf = (row: (typeof rows)[number]) => String(row.values[field] ?? "").toLowerCase();
    const matches = new Map<string, string>();
    for (const row of rows) {
      const year = fy === null ? "" : String(row.values[fy]);
      if (row.opens === null || numberOf(row) !== wanted) continue;
      if (financial_year === undefined || fy === null || year === financial_year) matches.set(row.opens.id, year);
    }
    const [first, ...others] = matches;
    if (first !== undefined && others.length === 0) return { kind, id: first[0] };
    if (first !== undefined) {
      throw new BadQuestion(
        `${kind} ${number} exists in several financial years: ${[...matches.values()].join(", ")}.`,
      );
    }
    const close = closeNumbers(wanted, rows.map(numberOf));
    const nearby = close.length > 0 ? ` Close ones: ${close.join(", ")}.` : "";
    throw new BadQuestion(`No ${kind} has the number ${number}.${nearby}`);
  }

  /** What the model must know when a filter names a document that is not there: whether it exists, and the close ones. */
  async function absent({ from, where = [] }: Question, rows: readonly Row[], today: IsoDate): Promise<string> {
    const lines: string[] = [];
    for (const { field, op, value } of where) {
      if (!Object.hasOwn(RECORDS, field) || (op !== "is" && op !== "contains") || typeof value !== "string") continue;
      const wanted = value.trim().toLowerCase();
      const numberOf = (row: Row) => String(row.values[field] ?? "").toLowerCase();
      const has = (row: Row) => (op === "is" ? numberOf(row) === wanted : numberOf(row).includes(wanted));
      if (wanted === "" || rows.some(has)) continue;
      const kind = field as keyof typeof RECORDS;
      const { rows: records } = await rowsOf(RECORDS[kind].dataset, today);
      if (records.some(has)) {
        lines.push(`The ${kind} ${value} is in the app but has nothing in ${from}.`);
        continue;
      }
      const close = closeNumbers(wanted, records.map(numberOf)).join(", ") || "none";
      lines.push(
        `No ${kind} has the number ${value}. Close ones: ${close}. Offer these; there is no need to look further.`,
      );
    }
    return lines.join("\n");
  }

  async function detail({ kind, id }: Opens): Promise<string> {
    // The wire side of the schemas, so quantities and amounts read as decimals, not stored integers (C3).
    const encoded = await {
      order: async () => z.encode(routes["po.detail"].response, await records.order(id)),
      receipt: async () => z.encode(routes["srv.detail"].response, await records.receipt(id)),
      challan: async () => z.encode(routes["dc.detail"].response, await records.challan(id)),
      invoice: async () => z.encode(routes["invoice.detail"].response, await records.invoice(id)),
    }[kind]();
    const text = JSON.stringify(encoded);
    return text.length <= RECORD_CHARS
      ? text
      : `${text.slice(0, RECORD_CHARS)}\n(The rest is left out. Use \`query\` for its lines.)`;
  }

  async function offered(input: z.infer<typeof zDownload>, desk: Desk): Promise<OfferedFile> {
    const { file, from, to } = input;
    if (file === "result") {
      const result = resultOf(desk, input.result);
      result.title = input.title?.trim() || result.title;
      return { file, id: result.id, label: result.title };
    }
    if (file === "challan" || file === "certificate" || file === "invoice") {
      if (input.number === undefined) throw new BadQuestion(`Which ${file}? Give its number.`);
      const { number, financial_year } = input;
      const kind = file === "invoice" ? "invoice" : "challan";
      const { id } = await find({ kind, number, ...(financial_year !== undefined && { financial_year }) }, desk.today);
      return { file, id, label: `${DOCUMENTS[file]} ${number}` };
    }
    const report = file as keyof typeof REPORTS;
    return {
      file: report,
      label: REPORTS[report],
      ...(from !== undefined && { from: from as IsoDate }),
      ...(to !== undefined && { to: to as IsoDate }),
    };
  }

  /** One tool: its input schema, what the user reads while it runs, and what it does. */
  const tool = <S extends z.ZodType>(
    description: string,
    input: S,
    note: (input: z.infer<S>) => string,
    use: (input: z.infer<S>, desk: Desk) => string | Promise<string>,
  ) => ({ description, input, note, use });

  const tools = {
    query: tool(
      "Search the app's data, or total it. Give `columns` for a list of records, or `group_by` and `totals` for figures. The result gets a name (r1, r2, …) for `show` and `download`.",
      zQuery,
      ({ from }) => `Looking through ${from.replaceAll("_", " ")}`,
      async ({ show: wanted, say, ...question }, desk) => {
        const { dataset, rows } = await rowsOf(question.from, desk.today);
        const table = runQuestion(question, dataset.fields, dataset.defaults, rows);
        const name = `r${desk.results.size + 1}`;
        const result: Result = { id: newId(), table, title: "Result" };
        desk.results.set(name, result);
        const lines = [forModel(name, table), await absent(question, rows, desk.today)];
        let shownWell = true;
        // An empty table would only be in the way of the words that explain it.
        if (wanted !== undefined && table.rows.length > 0) {
          try {
            show(desk, result, wanted);
            lines.push("Shown to the user under your answer. To correct it, show another with the same title.");
          } catch (error) {
            if (!(error instanceof BadQuestion)) throw error;
            shownWell = false;
            lines.push(`Not shown: ${error.message}`);
          }
        }
        const told = (question.totals ?? []).every(({ fn }) => TOLD_UNSEEN.has(fn));
        if (say !== undefined && shownWell && told) desk.draft = { say, table, question };
        return lines.filter((line) => line !== "").join("\n");
      },
    ),
    record: tool(
      "Read one order, receipt, challan or invoice in full: every field, its lines, linked documents and open mismatches.",
      zRecordInput,
      ({ kind, number }) => `Reading ${kind} ${number}`,
      async (input, desk) => detail(await find(input, desk.today)),
    ),
    show: tool(
      "Put an earlier result on the user's screen under your answer, as a table or as bars. The app fills in the figures itself.",
      zShow,
      () => "Preparing the answer",
      ({ result, ...how }, desk) => {
        show(desk, resultOf(desk, result), how);
        return "Shown to the user under your answer.";
      },
    ),
    download: tool(
      "Give the user an Excel file. It starts downloading with your answer. `result` is a query's rows; the others are the app's own documents, registers and reports.",
      zDownload,
      () => "Preparing the file",
      async (input, desk) => {
        const file = await offered(input, desk);
        put(desk.answer.files, file, ({ label }) => label);
        return `${file.label} will download with your answer.`;
      },
    ),
    open: tool(
      "Open a record or a screen of the app for the user. Give one of them.",
      zOpen,
      () => "Opening it",
      async ({ record, screen }, desk) => {
        if (record !== undefined) desk.answer.open = await find(record, desk.today);
        else if (screen !== undefined) desk.answer.open = { screen };
        else throw new BadQuestion("Give a record or a screen.");
        return "It opens with your answer.";
      },
    ),
  };

  const lookup = (name: string) => (Object.hasOwn(tools, name) ? tools[name as keyof typeof tools] : undefined);

  /** Runs one call; a bad input goes back to the model as an error it can correct. */
  async function runTool(call: ToolCall, desk: Desk): Promise<ToolResult> {
    const result = { type: "tool_result", tool_use_id: call.id } as const;
    const found = lookup(call.name);
    if (found === undefined) return { ...result, content: `There is no tool "${call.name}".`, is_error: true };
    const input = found.input.safeParse(call.input);
    if (!input.success) return { ...result, content: z.prettifyError(input.error), is_error: true };
    try {
      // `found` pairs its own schema and function; TypeScript loses that pairing in a lookup by name.
      const use = found.use as (input: unknown, desk: Desk) => string | Promise<string>;
      return { ...result, content: await use(input.data, desk) };
    } catch (error) {
      if (error instanceof BadQuestion) return { ...result, content: error.message, is_error: true };
      throw error;
    }
  }

  return {
    specs: Object.entries(tools).map(([name, { description, input }]): ToolSpec => {
      const { $schema: _, ...schema } = z.toJSONSchema(input);
      return { name, description, input_schema: schema };
    }),
    run: runTool,
    /** Whether `call` only adds to the answer, so nothing it returns is worth another look. */
    finishes: (call: ToolCall): boolean => FINISHING.has(call.name),
    /** What the user reads while `call` runs. */
    note(call: ToolCall): string {
      const found = lookup(call.name);
      const input = found?.input.safeParse(call.input);
      return found && input?.success ? (found.note as (input: unknown) => string)(input.data) : "Checking the data";
    },
  };
}
