// What a mismatch says on every screen: its plain name, one sentence on what is wrong, and one on what to do (INV-58).
import { type FlagType, parseQty } from "@senstosales/domain";
import { fmtQty, type RouteOutput } from "@senstosales/schemas";

export type FlagRow = RouteOutput<"flags.list">["items"][number];
type Content = Pick<FlagRow, "type" | "scopeType" | "details">;

/** A quantity of the flag's details (a decimal string) as the screens show one; other text as it is. */
function qty(text: string | null): string {
  const parsed = parseQty(text ?? "");
  return parsed.ok ? fmtQty(parsed.value) : (text ?? "—");
}

interface Words {
  readonly name: string;
  readonly wrong: (flag: Content) => string;
  readonly todo: (flag: Content) => string;
}

/** The paper a flag is about, by the field or the line it names. */
const paper = ({ scopeType, details }: Content): "invoice" | "challan" =>
  scopeType === "invoice_item" || details.field === "invoice_no" ? "invoice" : "challan";

/** "only 77 were", "only 1 was". */
const were = (text: string | null): string => `${qty(text)} ${qty(text) === "1" ? "was" : "were"}`;

const WORDS: Record<FlagType, Words> = {
  QTY_MISMATCH: {
    name: "Quantity differs",
    wrong: ({ details: d }) => `The receipt says ${were(d.actual)} ordered. The order says ${qty(d.expected)}.`,
    todo: () => "Check the order. If BHEL changed it, get it again.",
  },
  OVER_DISPATCH: {
    name: "Sent too much",
    wrong: ({ details: d }) => `${qty(d.actual)} sent, but only ${were(d.expected)} ordered.`,
    todo: () => "Check the quantities on this order's challans.",
  },
  OVER_INVOICE: {
    name: "Invoiced too much",
    wrong: ({ details: d }) => `${qty(d.actual)} invoiced, but only ${were(d.expected)} ordered.`,
    todo: () => "Check the quantities on this order's invoices.",
  },
  DOC_ON_CANCELLED_ITEM: {
    name: "Item cancelled",
    wrong: (f) => `There is ${paper(f) === "invoice" ? "an invoice" : "a challan"} for an item BHEL cancelled.`,
    todo: (f) => `Check if this ${paper(f)} is still needed.`,
  },
  MANUAL_ADJUSTMENT_OVERLAP: {
    name: "Counted twice?",
    wrong: ({ details: d }) => `${qty(d.actual)} typed as sent, then a challan was made too.`,
    todo: () => "Check that the same goods are not counted twice.",
  },
  DOC_NUMBER_CONFLICT: {
    name: "Another order",
    wrong: (f) => `${paper(f) === "invoice" ? "Invoice" : "Challan"} ${f.details.actual} belongs to another order.`,
    todo: () => "Ask BHEL which order this receipt is for.",
  },
  SRV_PO_ITEM_ZERO: {
    name: "No item number",
    wrong: () => "The receipt has 0 as the item number.",
    todo: () => "Ask BHEL which item it is for.",
  },
  SRV_DUPLICATE_ITEM: {
    name: "Line repeated",
    wrong: ({ details: d }) => {
      const [item = "", line = ""] = d.actual.split("/");
      return `The receipt has item ${item}, line ${line} more than once.`;
    },
    todo: () => "Check with BHEL that the goods are not counted twice.",
  },
  SRV_UNKNOWN_PO_ITEM: {
    name: "Item not in order",
    wrong: ({ details: d }) => `The receipt has item ${d.actual}. This order does not.`,
    todo: () => "Get this order from BHEL again, then check.",
  },
};

export const mismatchName = (type: FlagType): string => WORDS[type].name;
/** What does not agree, with the numbers; `itemNo` is the order item, where the screen knows it. */
export function whatIsWrong(flag: Content, itemNo?: string): string {
  const wrong = WORDS[flag.type].wrong(flag);
  return itemNo === undefined ? wrong : `Item ${itemNo}: ${wrong}`;
}
export const whatToDo = (flag: Content): string => WORDS[flag.type].todo(flag);

interface DocumentLink {
  readonly to: "/srv/$id" | "/dc/$id" | "/invoice/$id";
  readonly id: string;
  readonly text: string;
}

/** The paper to open: the receipt the flag is on, else the first challan or invoice it cites; none for an order item. */
export function documentOf(flag: Pick<FlagRow, "srvId" | "srvNumber"> & Content): DocumentLink | null {
  if (flag.srvId !== null) return { to: "/srv/$id", id: flag.srvId, text: `Receipt ${flag.srvNumber ?? ""}`.trim() };
  const [cited] = flag.details.docIds;
  if (cited === undefined) return null;
  return paper(flag) === "invoice"
    ? { to: "/invoice/$id", id: cited, text: "Open invoice" }
    : { to: "/dc/$id", id: cited, text: "Open challan" };
}
