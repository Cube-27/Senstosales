import { FLAG_TYPES } from "@senstosales/domain";
import { describe, expect, it } from "vite-plus/test";

import {
  documentOf,
  type FlagRow,
  mismatchName,
  whatIsWrong,
  whatToDo,
} from "../src/components/modules/deviations/issue.ts";

type Flag = Pick<FlagRow, "type" | "scopeType" | "details" | "srvId" | "srvNumber">;

const DOC = "01J00000000000000000000DC1";
const SRV = "01J00000000000000000000SV1";

const flag = (
  type: Flag["type"],
  scopeType: Flag["scopeType"],
  details: Partial<Flag["details"]> & { actual: string },
): Flag => ({
  type,
  scopeType,
  details: { field: "", expected: null, docIds: [], ...details },
  srvId: scopeType === "srv_item" ? SRV : null,
  srvNumber: scopeType === "srv_item" ? "7000001" : null,
});

describe("mismatch sentences (INV-58)", () => {
  it.each<[string, Flag]>([
    [
      "The receipt says 1,200 were ordered. The order says 10.5.",
      flag("QTY_MISMATCH", "srv_item", { field: "ord_qty", expected: "10.5", actual: "1200" }),
    ],
    [
      "500 sent, but only 77 were ordered.",
      flag("OVER_DISPATCH", "po_item", { field: "dsp_qty", expected: "77", actual: "500" }),
    ],
    [
      "2 sent, but only 1 was ordered.",
      flag("OVER_DISPATCH", "po_item", { field: "dsp_qty", expected: "1", actual: "2" }),
    ],
    [
      "The receipt says 1 was ordered. The order says 2.",
      flag("QTY_MISMATCH", "srv_item", { field: "ord_qty", expected: "2", actual: "1" }),
    ],
    [
      "12 invoiced, but only 10 were ordered.",
      flag("OVER_INVOICE", "po_item", { field: "invoiced_qty", expected: "10", actual: "12" }),
    ],
    [
      "There is a challan for an item BHEL cancelled.",
      flag("DOC_ON_CANCELLED_ITEM", "dc_item", { field: "status", actual: "Cancelled", docIds: [DOC] }),
    ],
    [
      "There is an invoice for an item BHEL cancelled.",
      flag("DOC_ON_CANCELLED_ITEM", "invoice_item", { field: "status", actual: "Cancelled", docIds: [DOC] }),
    ],
    [
      "4 typed as sent, then a challan was made too.",
      flag("MANUAL_ADJUSTMENT_OVERLAP", "po_item", { field: "manual_dispatched_qty", actual: "4", docIds: [DOC] }),
    ],
    [
      "Challan 103 belongs to another order.",
      flag("DOC_NUMBER_CONFLICT", "srv_item", { field: "challan_no", actual: "103", docIds: [DOC] }),
    ],
    [
      "Invoice 7 belongs to another order.",
      flag("DOC_NUMBER_CONFLICT", "srv_item", { field: "invoice_no", actual: "7", docIds: [DOC] }),
    ],
    ["The receipt has 0 as the item number.", flag("SRV_PO_ITEM_ZERO", "srv_item", { actual: "0" })],
    ["The receipt has item 10, line 1 more than once.", flag("SRV_DUPLICATE_ITEM", "srv_item", { actual: "10/1" })],
    ["The receipt has item 30. This order does not.", flag("SRV_UNKNOWN_PO_ITEM", "srv_item", { actual: "30" })],
  ])("%s", (sentence, row) => {
    expect(whatIsWrong(row)).toBe(sentence);
    expect(whatToDo(row)).toMatch(/^(Check|Ask|Get) .+\.$/);
  });

  it("names the order item where the screen knows it", () => {
    const over = flag("OVER_DISPATCH", "po_item", { expected: "10", actual: "12" });
    expect(whatIsWrong(over, "20")).toBe("Item 20: 12 sent, but only 10 were ordered.");
  });

  it("gives every type a name of its own, with no code in it", () => {
    const names = FLAG_TYPES.map(mismatchName);
    expect(new Set(names).size).toBe(FLAG_TYPES.length);
    expect(names.filter((name) => /[A-Z]{2}|_/.test(name))).toEqual([]);
  });

  it("opens the receipt, else the cited challan or invoice, else nothing", () => {
    const cancelled = { field: "status", actual: "Cancelled", docIds: [DOC] };
    expect(documentOf(flag("SRV_PO_ITEM_ZERO", "srv_item", { actual: "0" }))).toEqual({
      to: "/srv/$id",
      id: SRV,
      text: "Receipt 7000001",
    });
    expect(documentOf(flag("DOC_ON_CANCELLED_ITEM", "dc_item", cancelled))?.to).toBe("/dc/$id");
    expect(documentOf(flag("DOC_ON_CANCELLED_ITEM", "invoice_item", cancelled))?.to).toBe("/invoice/$id");
    expect(documentOf(flag("OVER_DISPATCH", "po_item", { expected: "1", actual: "2" }))).toBeNull();
  });
});
