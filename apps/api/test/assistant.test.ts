// The assistant over a scripted model and speech (A-30, INV-121..INV-123): it only reads, its figures come from the app's
// data, a failed step can be tried again, and the keys never leave the API. Synthetic values only (C1).
import type { NodeDb } from "@senstosales/db/node";
import { routes } from "@senstosales/schemas";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  type Message,
  type ModelReply,
  type ModelRequest,
  OutsideError,
  type ReplyBlock,
} from "../src/ports/assistant.ts";
import { apiRoutes } from "../src/routes/index.ts";
import { DATASETS } from "../src/services/assistant/datasets.ts";
import { createServices } from "../src/services/index.ts";
import { json, memoryLogger, testApp } from "./helpers.ts";
import { id, recompute, rows } from "./seed-rows.ts";
import { fixedClock, memoryStorage, supplierDb } from "./service-deps.ts";

const PO1 = id("P1");
const PO2 = id("P2");
const DC1 = id("D1");
const INV1 = id("N1");
const CLAUDE_KEY = "claude-key-7f3a";
const GROQ_KEY = "groq-key-7f3a";

let db: NodeDb;
beforeEach(async () => {
  db = await supplierDb();
  const r = rows(db);
  await db.batch([
    r.po({ id: PO1, poNumber: "4500001", poDate: "2025-04-10" }),
    r.po({ id: PO2, poNumber: "4500002", poDate: "2025-05-01", gemcNumber: "GEMC-1" }),
    // 10 of ₹100 on the first order, 4 on the second.
    r.item({ id: id("A1"), poId: PO1, poItemNo: 10, ordQty: 10_000, description: "Example flange", unit: "NOS" }),
    r.item({ id: id("A2"), poId: PO2, poItemNo: 10, ordQty: 4_000, description: "Example bolt", unit: "KG" }),
    // Due before 2025-06-01, the test's today, so late; the other is due after it.
    r.lot({ id: id("T1"), poItemId: id("A1"), lotNo: 1, delyQty: 10_000, delyDate: "2025-05-20" as never }),
    r.lot({ id: id("T2"), poItemId: id("A2"), lotNo: 1, delyQty: 4_000, delyDate: "2025-07-01" as never }),
    r.dc({ id: DC1, poId: PO1, number: "71", dcDate: "2025-05-05", createdAt: "2025-05-05T00:00:00.000Z" }),
    r.dcItem({ id: id("E1"), dcId: DC1, poItemId: id("A1"), dspQty: 6_000, packets: 2 }),
    r.invoice({
      id: INV1,
      poId: PO1,
      dcId: DC1,
      number: "81",
      invoiceDate: "2025-05-06",
      total: 600_00000,
      createdAt: "2025-05-06T00:00:00.000Z",
    }),
    r.srv({ id: id("S1"), poNumber: "4500001", poId: PO1, srvNumber: "91", srvDate: "2025-05-10" }),
    r.srvItem({ id: id("V1"), srvId: id("S1"), poItemId: id("A1"), rcdQty: 5_000 }),
  ]);
  await recompute(db, PO1, PO2);
});
afterEach(() => db.close());

const use = (name: string, input: unknown, callId = `t-${name}`): ReplyBlock => ({
  type: "tool_use",
  id: callId,
  name,
  input,
});
const tools = (...content: ReplyBlock[]): ModelReply => ({ stop: "tools", content });
const says = (text: string): ModelReply => ({ stop: "answer", content: [{ type: "text", text }] });

/** The app with an assistant whose model gives `script` in turn; `asked` keeps what the model was sent. */
function assistantApp(...script: (ModelReply | Error | "hangs")[]) {
  const asked: ModelRequest[] = [];
  const logger = memoryLogger();
  const services = createServices({
    db,
    clock: fixedClock,
    storage: memoryStorage(),
    jobs: { enqueue: () => {}, holds: () => false },
    assistant: {
      logger,
      model: {
        reply(key, request) {
          expect(key).toBe(CLAUDE_KEY);
          asked.push(request);
          const next = script[asked.length - 1] ?? new Error("the script has ended");
          if (next === "hangs") {
            return new Promise((_, reject) => {
              request.signal.addEventListener("abort", () => reject(new OutsideError("stopped", "given up")));
            });
          }
          return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
        },
      },
      speech: {
        transcribe: (_key, { bytes }) =>
          bytes.length === 0 ? Promise.resolve("") : Promise.resolve(`heard ${bytes.join(",")}`),
      },
    },
  });
  const { client, send } = testApp(apiRoutes(services));
  /** Asks and follows the steps to the end. */
  async function ask(text: string, conversationId: string | null = null) {
    let turn = await client.request("assistant.ask", { body: { conversationId, text } });
    while (turn.state === "working") {
      turn = await client.request("assistant.next", { params: { id: turn.conversationId } });
    }
    return turn;
  }
  const saveKeys = () => client.request("assistant.setKeys", { body: { claudeKey: CLAUDE_KEY, groqKey: GROQ_KEY } });
  return { asked, ask, client, logger, saveKeys, send };
}

const NOTE =
  "(From the app: today is 01/06/2025 in India, financial year 2025-26. Newest records: order 01/05/2025, challan 05/05/2025, invoice 06/05/2025, receipt 10/05/2025.)";

/** What the last tools answered the model. */
function toolAnswers(messages: readonly Message[]) {
  const last = messages.at(-1);
  return last?.role === "user" ? last.content.flatMap((block) => (block.type === "tool_result" ? [block] : [])) : [];
}

describe("answers from the app's data (INV-122)", () => {
  it("looks up, shows the stored figures, links the record and gives the Excel file", async () => {
    const app = assistantApp(
      tools(use("query", { from: "invoices", columns: ["invoice", "order", "total"] })),
      tools(use("show", { result: "r1", title: "Bills", as: "table" })),
      says("One bill."),
    );
    await app.saveKeys();
    const first = await app.client.request("assistant.ask", { body: { conversationId: null, text: "bills?" } });
    expect(first).toMatchObject({ state: "working", note: "Looking through invoices", answer: null });

    const params = { id: first.conversationId };
    await app.client.request("assistant.next", { params });
    const { state, answer } = await app.client.request("assistant.next", { params });
    expect(state).toBe("done");
    expect(answer).toEqual({
      text: "One bill.",
      blocks: [
        {
          kind: "table",
          resultId: expect.any(String),
          title: "Bills",
          columns: [
            { label: "Invoice", numeric: false },
            { label: "Order", numeric: false },
            { label: "Total", numeric: true },
          ],
          rows: [{ cells: ["81", "4500001", "₹600.00"], opens: { kind: "invoice", id: INV1 } }],
          total: 1,
        },
      ],
      files: [],
      open: null,
    });
    const file = await app.client.request("assistant.resultExcel", { params: { id: answer!.blocks[0]!.resultId } });
    expect(file.fileName).toBe("Bills.xlsx");
    // A workbook is a zip.
    expect(Array.from(file.bytes.slice(0, 2))).toEqual([0x50, 0x4b]);
  });

  it("runs several lookups in one step and sends all their answers back together", async () => {
    const app = assistantApp(
      tools(use("query", { from: "orders" }, "a"), use("query", { from: "lots" }, "b")),
      says("Done."),
    );
    await app.saveKeys();
    await app.ask("both");
    expect(toolAnswers(app.asked[1]!.messages).map((r) => [r.tool_use_id, JSON.parse(r.content).result])).toEqual([
      ["a", "r1"],
      ["b", "r2"],
    ]);
  });

  it("goes on in the same conversation, with fresh answers", async () => {
    const app = assistantApp(says("First."), says("Second."));
    await app.saveKeys();
    const first = await app.ask("one");
    const second = await app.ask("two", first.conversationId);
    expect(second).toMatchObject({ conversationId: first.conversationId, answer: { text: "Second.", blocks: [] } });
    expect(app.asked[1]!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(app.asked[1]!.system).toBe(app.asked[0]!.system);
    // The day and the newest records are told once, beside the question; the instructions never change.
    expect(app.asked[1]!.messages.map(({ content }) => content.map((block) => "text" in block && block.text))).toEqual([
      [NOTE, "one"],
      ["First."],
      ["two"],
    ]);
  });

  it("tells the new day when the app was left open overnight", async () => {
    const app = assistantApp(says("First."), says("Second."));
    await app.saveKeys();
    const { conversationId } = await app.ask("one");
    const today = vi.spyOn(fixedClock, "today").mockReturnValue("2025-06-02" as never);
    try {
      await app.ask("two", conversationId);
    } finally {
      today.mockRestore();
    }
    expect(JSON.stringify(app.asked[1]!.messages.at(-1))).toContain("today is 02/06/2025");
  });

  const ORDERS_LEFT = {
    from: "orders",
    totals: [
      { name: "Orders", fn: "count" },
      { name: "Left", fn: "sum", field: "left_to_send_value" },
    ],
  };
  const say = (text: string, question: object = ORDERS_LEFT) => tools(use("query", { ...question, say: text }));

  it("answers in one step when the model wrote the sentence, with the app's own figures in it", async () => {
    const app = assistantApp(say("{Orders} orders, {Left} left."), says("Next."));
    await app.saveKeys();
    const turn = await app.ask("pending?");
    expect(turn).toMatchObject({ state: "done", answer: { text: "2 orders, ₹800.00 left." } });
    expect(app.asked).toHaveLength(1);
    // The next question follows what the person read.
    await app.ask("and?", turn.conversationId);
    expect(app.asked[1]!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    expect(app.asked[1]!.messages[3]?.content).toEqual([{ type: "text", text: "2 orders, ₹800.00 left." }]);
  });

  it("shows a list with its sentence in one step, and the table while it goes on", async () => {
    const show = { title: "Orders", as: "table", columns: ["order"] };
    const list = { from: "orders", columns: ["order"], show };
    const one = assistantApp(say("{rows} orders.", list));
    await one.saveKeys();
    expect(await one.ask("orders?")).toMatchObject({
      answer: { text: "2 orders.", blocks: [{ title: "Orders", total: 2 }] },
    });

    const two = assistantApp(tools(use("query", list)), says("Two."));
    await two.saveKeys();
    const first = await two.client.request("assistant.ask", { body: { conversationId: null, text: "orders?" } });
    expect(first).toMatchObject({ state: "working", answer: { text: "", blocks: [{ title: "Orders" }] } });
  });

  it.each([
    ["nothing was found", "{rows} orders.", { from: "orders", where: [{ field: "order", op: "is", value: "9" }] }],
    [
      "the total is zero",
      "{Billed} billed.",
      {
        from: "orders",
        where: [{ field: "order", op: "is", value: "4500002" }],
        totals: [{ name: "Billed", fn: "sum", field: "billed" }],
      },
    ],
    ["it names a column that is not there", "{Value} left.", ORDERS_LEFT],
    ["it has a number of its own", "{Orders} orders from 57 buyers.", ORDERS_LEFT],
    ["a limit hides how many there are", "{rows} orders.", { from: "orders", columns: ["order"], limit: 1 }],
    [
      "an average needs a look",
      "{Mean} each.",
      {
        from: "orders",
        totals: [{ name: "Mean", fn: "average", field: "left_to_send_value" }],
      },
    ],
    [
      "its table could not be shown",
      "{rows} orders.",
      {
        from: "orders",
        columns: ["order"],
        show: { title: "Orders", as: "table", columns: ["nothing"] },
      },
    ],
  ])("looks at the result first when %s", async (_, text, question) => {
    const app = assistantApp(say(text, question), says("Looked."));
    await app.saveKeys();
    expect(await app.ask("orders?")).toMatchObject({ answer: { text: "Looked.", blocks: [] } });
  });

  it("sends back an answer with an amount no result has, once", async () => {
    const app = assistantApp(
      tools(use("query", ORDERS_LEFT)),
      says("₹900.00 is left."),
      says("₹800.00 is left."),
      says("₹77.00 is left."),
      says("₹77.00 is left."),
    );
    await app.saveKeys();
    const turn = await app.ask("left?");
    expect(turn.answer?.text).toBe("₹800.00 is left.");
    expect(JSON.stringify(app.asked[2]!.messages.at(-1))).toContain("no result has ₹900.00");
    // Said twice, it stands: the check must not keep the person waiting.
    expect((await app.ask("sure?", turn.conversationId)).answer?.text).toBe("₹77.00 is left.");
    expect(app.asked).toHaveLength(5);
  });

  it("offers the close numbers for one that does not exist, and says when only its lines are missing", async () => {
    const where = (value: string) => [{ field: "order", op: "is", value }];
    const app = assistantApp(
      tools(
        use("query", { from: "orders", where: where("4500091") }, "a"),
        use("query", { from: "challans", where: where("4500002") }, "b"),
        use("query", { from: "orders", where: where("4500002") }, "c"),
      ),
      says("Which one?"),
    );
    await app.saveKeys();
    await app.ask("order 4500091");
    const [wrong, empty, right] = toolAnswers(app.asked[1]!.messages).map((r) => r.content);
    expect(wrong).toContain("No order has the number 4500091. Close ones: 4500001, 4500002.");
    expect(empty).toContain("The order 4500002 is in the app but has nothing in challans.");
    expect(right).not.toContain("\n");
  });

  it("a new question ends the one still being answered", async () => {
    const app = assistantApp(tools(use("query", { from: "orders" })), "hangs", says("Second."));
    await app.saveKeys();
    const { conversationId } = await app.client.request("assistant.ask", {
      body: { conversationId: null, text: "one" },
    });
    const first = app.client.request("assistant.next", { params: { id: conversationId } });
    await vi.waitFor(() => expect(app.asked).toHaveLength(2));
    expect((await app.ask("two", conversationId)).answer?.text).toBe("Second.");
    expect(await first).toMatchObject({ state: "failed", note: "Stopped." });
    // Nothing went wrong, so nothing is logged.
    expect(app.logger.lines).toEqual([]);
  });

  it("a question replaced before its turn is not sent to the model", async () => {
    const app = assistantApp(tools(use("query", { from: "orders" })), "hangs", says("Third."));
    await app.saveKeys();
    const { conversationId } = await app.client.request("assistant.ask", {
      body: { conversationId: null, text: "one" },
    });
    const first = app.client.request("assistant.next", { params: { id: conversationId } });
    await vi.waitFor(() => expect(app.asked).toHaveLength(2));
    const [second, third] = await Promise.all([app.ask("two", conversationId), app.ask("three", conversationId)]);
    expect(await first).toMatchObject({ state: "failed" });
    expect(second).toMatchObject({ state: "failed", note: "Stopped." });
    expect(third.answer?.text).toBe("Third.");
    expect(app.asked).toHaveLength(3);
  });

  it("reads a record in full, offers the official files and opens screens", async () => {
    const app = assistantApp(
      tools(use("record", { kind: "challan", number: "71" })),
      tools(
        use("download", { file: "certificate", number: "71" }, "a"),
        use("download", { file: "order_register", from: "2025-04-01" }, "b"),
        use("open", { screen: "new_invoice" }, "c"),
      ),
      says("Here."),
    );
    await app.saveKeys();
    const { answer } = await app.ask("challan 71");
    const detail = JSON.parse(toolAnswers(app.asked[1]!.messages)[0]!.content) as { items: { dspQty: string }[] };
    expect(detail.items[0]?.dspQty).toBe("6");
    expect(answer).toMatchObject({
      files: [
        { file: "certificate", id: DC1, label: "Guarantee certificate 71" },
        { file: "order_register", from: "2025-04-01", label: "Order register" },
      ],
      open: { screen: "new_invoice" },
    });
  });

  it("ends with the words said beside a shown table, without another reply", async () => {
    const app = assistantApp(
      tools(use("query", { from: "orders", columns: ["order", "left_to_send_value"] })),
      tools({ type: "text", text: "In all ₹400." }, use("show", { result: "r1", title: "Orders", as: "table" })),
      says("Next."),
    );
    await app.saveKeys();
    const first = await app.ask("orders?");
    expect(first).toMatchObject({ answer: { text: "In all ₹400.", blocks: [{ title: "Orders" }] } });
    expect(app.asked).toHaveLength(2);
    const params = { id: first.conversationId };
    expect(await app.client.request("assistant.next", { params })).toMatchObject({
      state: "done",
      answer: first.answer,
    });
    expect(app.asked).toHaveLength(2);
    await app.ask("and?", first.conversationId);
    expect(app.asked[2]!.messages.at(-1)?.content.map((block) => block.type)).toEqual(["tool_result", "text"]);
  });

  it("goes on when a table beside the words could not be shown", async () => {
    const show = use("show", { result: "r9", title: "Orders", as: "table" });
    const app = assistantApp(tools({ type: "text", text: "Here." }, show), says("No list."));
    await app.saveKeys();
    expect(await app.ask("orders?")).toMatchObject({ answer: { text: "No list.", blocks: [] } });
  });

  it("tells the model what was wrong with a lookup, and goes on", async () => {
    const app = assistantApp(
      tools(
        use("query", { from: "payments" }, "a"),
        use("query", { from: "orders", limit: -1 }, "b"),
        use("record", { kind: "order", number: "45000" }, "c"),
        use("remove", {}, "d"),
        use("show", { result: "r9", title: "x", as: "table" }, "e"),
      ),
      says("Sorry."),
    );
    await app.saveKeys();
    expect(await app.ask("?")).toMatchObject({ state: "done" });
    const answers = toolAnswers(app.asked[1]!.messages);
    expect(answers.every((a) => a.is_error)).toBe(true);
    expect(answers.map((a) => a.content)).toEqual([
      expect.stringContaining('No dataset "payments"'),
      expect.stringContaining("limit"),
      expect.stringContaining("Close ones: 4500001, 4500002"),
      'There is no tool "remove".',
      expect.stringContaining('No result "r9"'),
    ]);
  });
});

describe("the datasets", () => {
  const load = async (name: string) => {
    const dataset = DATASETS[name]!;
    const loaded = await dataset.load(db, fixedClock.today());
    // Every row fills exactly the declared fields, and the default columns exist.
    for (const row of loaded) expect(Object.keys(row.values).sort()).toEqual(Object.keys(dataset.fields).sort());
    for (const column of dataset.defaults) expect(Object.keys(dataset.fields)).toContain(column);
    return loaded.map((row) => row.values);
  };

  it("say what was ordered, sent, received and billed as the screens do", async () => {
    expect(await load("orders")).toMatchObject([
      {
        order: "4500001",
        ordered: 10_000,
        sent: 6_000,
        received: 5_000,
        left_to_send: 4_000,
        left_to_send_value: 400_00000,
        billed: 600_00000,
        items: 1,
        challans: 1,
        invoices: 1,
        receipts: 1,
      },
      { order: "4500002", gemc_number: "GEMC-1", sent: 0, left_to_send_value: 400_00000, billed: 0, challans: 0 },
    ]);
  });

  it("leave cancelled items out of an order's totals", async () => {
    await db.batch([
      rows(db).item({
        id: id("A3"),
        poId: PO2,
        poItemNo: 20,
        ordQty: 9_000,
        cancelledAt: "2025-05-02T00:00:00.000Z" as never,
      }),
    ]);
    await recompute(db, PO2);
    expect((await load("orders"))[1]).toMatchObject({ order: "4500002", items: 1, left_to_send_value: 400_00000 });
    expect((await load("order_items")).map((r) => r["status"])).toContain("Cancelled");
  });

  it("call an item late only when its date has passed and it is not sent in full", async () => {
    expect((await load("order_items")).map((r) => [r["order"], r["late"], r["first_due"]])).toEqual([
      ["4500001", true, "2025-05-20"],
      ["4500002", false, "2025-07-01"],
    ]);
    expect((await load("lots")).map((r) => [r["days_to_due"], r["late"], r["lot_value"]])).toEqual([
      [-12, true, 1000_00000],
      [30, false, 400_00000],
    ]);
  });

  it("cover challans, invoices, receipts, mismatches and history", async () => {
    expect(await load("challans")).toMatchObject([
      { challan: "71", invoice: "81", billed_in_app: true, value: 600_00000, packets: 2 },
    ]);
    expect(await load("challan_items")).toMatchObject([{ challan: "71", sent: 6_000, unit: "NOS" }]);
    expect(await load("invoices")).toMatchObject([{ invoice: "81", challan: "71", total: 600_00000 }]);
    expect(await load("receipt_lines")).toMatchObject([
      { receipt: "91", received: 5_000, received_value: 500_00000, order_in_app: true },
    ]);
    for (const name of ["invoice_items", "mismatches", "history"]) await load(name);
  });

  it("tell goods sent but not billed from goods still on order, and time the first receipt", async () => {
    // 10 ordered, 6 sent, none on an invoice line: 6 sent and not billed, though 10 are left to bill.
    expect((await load("order_items"))[0]).toMatchObject({
      left_to_bill: 10_000,
      sent_not_billed: 6_000,
      sent_not_billed_value: 600_00000,
    });
    expect(await load("orders")).toMatchObject([
      { first_receipt: "2025-05-10", days_to_first_receipt: 30, first_due: "2025-05-20", late: true },
      { first_receipt: null, days_to_first_receipt: null, first_due: "2025-07-01", late: false },
    ]);
  });

  it("count a line without packets as one, as the invoice prints it (INV-117)", async () => {
    const r = rows(db);
    await db.batch([
      r.dcItem({ id: id("E2"), dcId: DC1, poItemId: id("A1"), dspQty: 1_000 }),
      r.invoiceItem({ id: id("M1"), invoiceId: INV1, poItemId: id("A1"), qty: 1_000 }),
    ]);
    expect(await load("challans")).toMatchObject([{ packets: 3 }]);
    expect((await load("challan_items")).map((row) => row["packets"])).toEqual([2, 1]);
    expect(await load("invoice_items")).toMatchObject([{ packets: 1 }]);
  });

  it("give an invoice's lines the GEMC number of the invoice, not of its order", async () => {
    const r = rows(db);
    await db.batch([
      r.invoice({
        id: id("N2"),
        poId: PO2,
        number: "82",
        invoiceDate: "2025-05-07",
        total: 118_00000,
        createdAt: "2025-05-07T00:00:00.000Z",
        gemcNumber: "GEMC-EDITED",
      }),
      r.invoiceItem({ id: id("M2"), invoiceId: id("N2"), poItemId: id("A2"), qty: 1_000 }),
    ]);
    expect((await load("invoices")).find((row) => row["invoice"] === "82")).toMatchObject({
      gemc_number: "GEMC-EDITED",
    });
    expect(await load("invoice_items")).toMatchObject([{ invoice: "82", gemc_number: "GEMC-EDITED" }]);
  });

  it("say which receipt lines match no item of an order (INV-40)", async () => {
    await db.batch([rows(db).srvItem({ id: id("V2"), srvId: id("S1"), poItemId: null, poItemNo: 99, rcdQty: 7_000 })]);
    expect((await load("receipt_lines")).map((row) => [row["received"], row["on_order_item"]])).toEqual([
      [5_000, true],
      [7_000, false],
    ]);
  });
});

describe("it changes nothing (INV-121)", () => {
  it("has only the tools that read, show, download and open", async () => {
    const app = assistantApp(says("Hello."));
    await app.saveKeys();
    await app.ask("hi");
    expect(app.asked[0]!.tools.map((t) => t.name)).toEqual(["query", "record", "show", "download", "open"]);
  });

  it("leaves the database as it was", async () => {
    const app = assistantApp(
      tools(use("query", { from: "orders" }), use("record", { kind: "order", number: "4500001" })),
      tools(use("download", { file: "invoice", number: "81" })),
      says("Done."),
    );
    await app.saveKeys();
    const written: unknown[] = [];
    const { batch } = db;
    db.batch = ((statements: Parameters<typeof batch>[0]) => {
      written.push(statements);
      return batch.call(db, statements);
    }) as typeof db.batch;
    expect(await app.ask("everything")).toMatchObject({ state: "done" });
    expect(written).toEqual([]);
  });
});

describe("when a step fails", () => {
  const PLAIN = {
    key: "The Claude key is not accepted. Check it in Settings.",
    offline: "No internet. Check the connection and try again.",
    limit: "Claude is getting too many requests. Wait a minute and try again.",
  } as const;

  it.each(Object.entries(PLAIN))("%s is said plainly and can be tried again", async (problem, note) => {
    const app = assistantApp(
      tools(use("query", { from: "orders" })),
      new OutsideError(problem as keyof typeof PLAIN, "upstream words"),
      says("Two orders."),
    );
    await app.saveKeys();
    const failed = await app.ask("orders?");
    expect(failed).toMatchObject({ state: "failed", note, answer: null });
    // The service's own words go to the log, not to the user.
    expect(JSON.stringify(app.logger.lines)).toContain("upstream words");
    const params = { id: failed.conversationId };
    expect(await app.client.request("assistant.next", { params })).toMatchObject({
      state: "done",
      answer: { text: "Two orders." },
    });
    // The lookup was not lost: the second try carries the same messages.
    expect(app.asked[2]!.messages).toEqual(app.asked[1]!.messages);
  });

  it("a fault half way through a step leaves nothing in the answer to show twice", async () => {
    const show = use("show", { result: "r1", title: "Orders", as: "table" }, "a");
    const step = tools(show, use("query", { from: "lots" }, "b"));
    const app = assistantApp(tools(use("query", { from: "orders" })), step, step, says("Done."));
    await app.saveKeys();
    const { conversationId } = await app.client.request("assistant.ask", {
      body: { conversationId: null, text: "?" },
    });
    const params = { id: conversationId };
    const { load } = DATASETS["lots"]!;
    Object.assign(DATASETS["lots"]!, { load: () => Promise.reject(new Error("disk")) });
    try {
      await expect(app.client.request("assistant.next", { params })).rejects.toThrow();
    } finally {
      Object.assign(DATASETS["lots"]!, { load });
    }
    await app.client.request("assistant.next", { params });
    const { answer } = await app.client.request("assistant.next", { params });
    expect(answer?.blocks.map((block) => block.title)).toEqual(["Orders"]);
  });

  it("a new question after a failed one keeps the turns alternating", async () => {
    const app = assistantApp(new OutsideError("busy", "busy"), says("Fine."));
    await app.saveKeys();
    const { conversationId } = await app.ask("one");
    await app.ask("two", conversationId);
    expect(app.asked[1]!.messages).toEqual([
      {
        role: "user",
        content: [
          { type: "text", text: NOTE },
          { type: "text", text: "one" },
          { type: "text", text: "two" },
        ],
      },
    ]);
  });

  it("a refused or cut-off reply is not kept, and its lookups do not run", async () => {
    const cut: ModelReply = { stop: "cut-off", content: [use("query", { from: "orders" })] };
    const app = assistantApp(cut, says("Fine."));
    await app.saveKeys();
    const { conversationId, state } = await app.ask("one");
    expect(state).toBe("failed");
    await app.client.request("assistant.next", { params: { id: conversationId } });
    expect(app.asked[1]!.messages).toHaveLength(1);
  });

  it("stops looking after 12 steps and answers with what it has", async () => {
    const app = assistantApp(
      ...Array.from({ length: 11 }, () => tools(use("query", { from: "orders" }))),
      says("Enough."),
    );
    await app.saveKeys();
    expect(await app.ask("loop")).toMatchObject({ state: "done", answer: { text: "Enough." } });
    expect(app.asked.map((r) => r.mayUseTools)).toEqual([...Array.from({ length: 11 }, () => true), false]);
  });

  it("an unknown conversation is a 404", async () => {
    const app = assistantApp();
    await app.saveKeys();
    const res = await app.send("/api/assistant/ask", json("POST", { conversationId: PO1, text: "hi" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "conversation-not-found" });
  });
});

describe("the keys (INV-81)", () => {
  it("are saved one by one, answered only as saved, and cleared", async () => {
    const { client } = assistantApp();
    expect(await client.request("assistant.status")).toEqual({ claudeKeySaved: false, groqKeySaved: false });
    expect(await client.request("assistant.setKeys", { body: { groqKey: ` ${GROQ_KEY} ` } })).toEqual({
      claudeKeySaved: false,
      groqKeySaved: true,
    });
    expect(await client.request("assistant.setKeys", { body: { claudeKey: CLAUDE_KEY } })).toEqual({
      claudeKeySaved: true,
      groqKeySaved: true,
    });
    expect(await client.request("assistant.clearKeys")).toEqual({ claudeKeySaved: false, groqKeySaved: false });
  });

  it("never appear in an answer, the log, the history or what the model reads", async () => {
    const app = assistantApp(tools(use("query", { from: "history" })), new OutsideError("key", "bad key"));
    const bodies = [await (await app.send("/api/assistant/keys", json("PUT", { claudeKey: CLAUDE_KEY }))).text()];
    await app.ask("history?");
    bodies.push(JSON.stringify(app.logger.lines), JSON.stringify(app.asked));
    bodies.push(await (await app.send("/api/audit")).text());
    expect(bodies.join("\n")).toContain("secret.set");
    expect(bodies.join("\n")).not.toContain(CLAUDE_KEY);
  });

  it("are needed: without one the answer says where to save it", async () => {
    const { send } = assistantApp();
    const ask = await send("/api/assistant/ask", json("POST", { conversationId: null, text: "hi" }));
    expect([ask.status, await ask.json()]).toEqual([
      409,
      { code: "assistant-key-missing", message: "Save the Claude key in Settings first." },
    ]);
    const hear = await send("/api/assistant/hear", json("POST", { audio: "AQID", type: "audio/webm" }));
    expect(await hear.json()).toMatchObject({ message: "Save the Groq key in Settings first." });
  });
});

describe("a recording", () => {
  it("becomes text", async () => {
    const app = assistantApp();
    await app.saveKeys();
    const body = { audio: "AQID", type: "audio/webm;codecs=opus" };
    expect(await app.client.request("assistant.hear", { body })).toEqual({ text: "heard 1,2,3" });
  });

  it("that is not sound is refused", async () => {
    const { send } = assistantApp();
    const res = await send("/api/assistant/hear", json("POST", { audio: "AQID", type: "text/html" }));
    expect(res.status).toBe(400);
  });
});

it("every route of the assistant needs a session", () => {
  const open = Object.entries(routes).filter(([name, def]) => name.startsWith("assistant.") && "public" in def);
  expect(open).toEqual([]);
});
