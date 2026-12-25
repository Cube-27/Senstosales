// What each kind of flag (INV-58) means in plain words, for the order and receipt pages.
import type { RouteOutput } from "@senstosales/schemas";

type Flag = RouteOutput<"po.detail">["flags"][number];
type FlagType = Flag["type"];

const NAME: Record<FlagType, string> = {
  QTY_MISMATCH: "Ordered quantity is different",
  DOC_NUMBER_CONFLICT: "Number is from another order",
  OVER_DISPATCH: "Sent more than ordered",
  OVER_INVOICE: "Invoiced more than ordered",
  DOC_ON_CANCELLED_ITEM: "Item was cancelled",
  MANUAL_ADJUSTMENT_OVERLAP: "May be counted twice",
  SRV_PO_ITEM_ZERO: "Item number is 0",
  SRV_DUPLICATE_ITEM: "Line is there twice",
  SRV_UNKNOWN_PO_ITEM: "Item is not on the order",
};

/** The mismatch in a few words. */
export const mismatchName = (flag: Pick<Flag, "type">): string => NAME[flag.type];

const TEXT: Record<FlagType, (flag: Pick<Flag, "details" | "scopeType">) => string> = {
  QTY_MISMATCH: ({ details }) =>
    `The store receipt says ${details.actual} ordered. The order says ${details.expected ?? "—"}.`,
  DOC_NUMBER_CONFLICT: ({ details }) =>
    `The store receipt names ${details.field === "invoice_no" ? "invoice" : "challan"} ${details.actual}, which belongs to another order.`,
  OVER_DISPATCH: ({ details }) => `Sent ${details.actual}. Ordered ${details.expected ?? "—"}.`,
  OVER_INVOICE: ({ details }) => `Invoiced ${details.actual}. Ordered ${details.expected ?? "—"}.`,
  DOC_ON_CANCELLED_ITEM: ({ scopeType }) =>
    `${scopeType === "invoice_item" ? "An invoice" : "A challan"} has an item that is cancelled on the order.`,
  MANUAL_ADJUSTMENT_OVERLAP: ({ details }) =>
    `You typed ${details.actual} as sent without a challan. A challan was made after that.`,
  SRV_PO_ITEM_ZERO: () => "BHEL printed order item 0 on the store receipt.",
  SRV_DUPLICATE_ITEM: ({ details }) =>
    `The store receipt has order item / receipt line ${details.actual} more than once.`,
  SRV_UNKNOWN_PO_ITEM: ({ details }) => `The store receipt has item ${details.actual}, which is not on the order.`,
};

/** What does not match, with the numbers. */
export const mismatchText = (flag: Pick<Flag, "type" | "details" | "scopeType">): string => TEXT[flag.type](flag);
