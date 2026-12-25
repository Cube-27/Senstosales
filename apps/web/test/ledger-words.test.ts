import { describe, expect, it } from "vite-plus/test";

import { type AuditRow, changesOf, sentenceOf } from "../src/components/modules/ledger/describe.ts";

const row = (action: string, before: AuditRow["before"], after: AuditRow["after"], actor = "admin") =>
  ({ action, before, after, actor }) as AuditRow;

describe("history sentences", () => {
  it.each<[string, AuditRow]>([
    ["You made challan 12", row("dc.create", null, { number: "12" })],
    ["You deleted invoice 7", row("invoice.delete", { number: "7" }, null)],
    ["You changed challan 13", row("dc.update", { number: "12" }, { number: "13" })],
    ["You saved order 4500001 from its BHEL page", row("po.ingest", null, { poNumber: "4500001" })],
    [
      "You saved store receipt 7000001 from its BHEL page",
      row("srv.ingest", null, { poNumber: "4500001", srvNumber: "7000001" }),
    ],
    ["You logged in", row("app_user.login", null, null)],
    ["You added buyer Example Unit", row("buyer.create", null, { id: "b1", unitName: "Example Unit" })],
    ["You deleted buyer", row("buyer.delete", null, null)],
    ["someone logged in", row("app_user.login", null, null, "someone")],
    ["Thing Done", row("thing.done", null, null)],
  ])("%s", (sentence, entry) => {
    expect(sentenceOf(entry)).toBe(sentence);
  });

  it("lists only the named values that changed, dates as the screens show them", () => {
    const before = { number: "12", dcDate: "2025-05-01", vehicleNo: null, transporter: "A", version: 1 };
    const after = { number: "12", dcDate: "2025-05-02", vehicleNo: "XX-1", transporter: "A", version: 2 };
    expect(changesOf({ before, after }).map((c) => [c.label, c.before, c.after])).toEqual([
      ["Challan date", "01/05/2025", "02/05/2025"],
      ["Vehicle No.", "—", "XX-1"],
    ]);
  });

  it("shows a buyer renamed", () => {
    const changes = changesOf({ before: { unitName: "Example Unit" }, after: { unitName: "Test Unit" } });
    expect(changes.map((c) => [c.label, c.before, c.after])).toEqual([["Buyer name", "Example Unit", "Test Unit"]]);
  });

  it("shows a quantity typed as sent in units, and never a scaled amount", () => {
    expect(
      changesOf({ before: { manualDispatchedQty: 0 }, after: { manualDispatchedQty: 2500, total: 11800000 } }).map(
        (c) => [c.label, c.before, c.after],
      ),
    ).toEqual([["Quantity typed as sent", "0", "2.5"]]);
  });
});
