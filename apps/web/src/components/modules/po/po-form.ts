// The legacy manual PO form's values, its checks and the body it sends (SPEC-16 §2, SPEC-10 §2). Amounts are typed
// text until saved; a GEMC item's rate is the GST-inclusive one and the API stores the net derived from it (INV-20).
import type { IsoDate, Money, Qty } from "@senstosales/domain";
import { moneyToString, qtyValue, sumMoney } from "@senstosales/domain";
import type { RouteInput, RouteOutput } from "@senstosales/schemas";
import { fmtDate, parseDateInput } from "@senstosales/schemas/formatters";

import { moneyOf } from "../../../lib/search.ts";
import { blankToNull } from "../../../lib/text.ts";
import { type RawField, rawValue, withRawValues } from "./header-fields.ts";

type Detail = RouteOutput<"po.detail">;
type Body = RouteInput<"po.create">["body"];

/** The raw-header fields the form edits, in the legacy form's order. */
export const FORM_RAW_FIELDS = [
  "department",
  "supplierCode",
  "supplierName",
  "supplierGstin",
  "rcNo",
  "tinNo",
  "eccNo",
  "mpctNo",
  "ourRef",
  "inspectionAt",
  "consignee",
  "consigneeAddress",
] as const satisfies readonly RawField[];

type FormRawField = (typeof FORM_RAW_FIELDS)[number];

export interface FormItem {
  readonly poItemNo: number;
  readonly description: string;
  readonly materialCode: string;
  readonly unit: string;
  readonly ordQty: Qty;
  /** As typed; GST-inclusive on a GEMC PO. */
  readonly rate: string;
  /** The stored lots of an edited item, sent back unchanged; a new item has none (the API adds lot 1). */
  readonly lots: Body["items"][number]["lots"];
  readonly drawingNo: string | null;
}

export interface FormValues {
  readonly poNumber: string;
  readonly poDate: IsoDate | "";
  readonly orderType: string;
  readonly quotation: string;
  readonly gemcNumber: string;
  readonly gemcDate: IsoDate | "";
  readonly remarks: string;
  readonly raw: Record<FormRawField, string>;
  readonly items: FormItem[];
}

/** The form's raw-header fields, each read by `get`. */
const rawOf = (get: (field: FormRawField) => string) =>
  Object.fromEntries(FORM_RAW_FIELDS.map((field) => [field, get(field)])) as Record<FormRawField, string>;

/** A new sheet's empty item rows; the ones left empty are not saved. */
const EMPTY_ROWS = 5;

/** A new PO: today's date, as legacy defaulted it, and empty rows to type items in. */
export const emptyForm = (today: IsoDate | ""): FormValues => ({
  poNumber: "",
  poDate: today,
  orderType: "",
  quotation: "",
  gemcNumber: "",
  gemcDate: "",
  remarks: "",
  raw: rawOf(() => ""),
  items: newItems(EMPTY_ROWS, []),
});

/**
 * The next item number on the BHEL pattern (10, 20, …): ten past the largest in the form or ever stored on the PO,
 * cancelled and removed items included. The API matches items by number, so a reused number would take over the old
 * item's id and documents.
 */
export const nextItemNo = (items: readonly Pick<FormItem, "poItemNo">[], stored: readonly number[] = []): number =>
  Math.max(0, ...stored, ...items.map((i) => i.poItemNo)) + 10;

export const newItem = (items: readonly FormItem[], stored: readonly number[] = []): FormItem => ({
  poItemNo: nextItemNo(items, stored),
  description: "",
  materialCode: "",
  unit: "",
  ordQty: 0 as Qty,
  rate: "",
  lots: [],
  drawingNo: null,
});

/** `count` new items, numbered on from `items` and the stored numbers. */
export function newItems(count: number, items: readonly FormItem[], stored: readonly number[] = []): FormItem[] {
  const added: FormItem[] = [];
  while (added.length < count) added.push(newItem([...items, ...added], stored));
  return added;
}

/** A row nothing was typed in. A stored item is never one: clearing its cells is a mistake, not a removal. */
const isEmptyRow = (item: FormItem, stored: readonly number[]): boolean =>
  !stored.includes(item.poItemNo) &&
  item.ordQty === 0 &&
  [item.description, item.materialCode, item.unit, item.rate].every((text) => text.trim() === "");

/** The items the order has: every row but the empty ones. */
export const usedItems = (items: readonly FormItem[], stored: readonly number[] = []): FormItem[] =>
  items.filter((item) => !isEmptyRow(item, stored));

/**
 * A stored PO as the form shows it for editing; rates are the GST-inclusive source rates (INV-17). Cancelled items
 * stay out: an item sent back would be restored (INV-48), and an amended-out item stays cancelled (INV-63).
 */
export function formFromDetail({ po, items }: Detail): FormValues {
  return {
    poNumber: po.poNumber,
    poDate: po.poDate ?? "",
    orderType: po.orderType ?? "",
    quotation: po.quotation ?? "",
    gemcNumber: po.gemcNumber ?? "",
    gemcDate: parseDateInput(rawValue(po.rawHeader, "gemcDate")) ?? "",
    remarks: po.remarks ?? "",
    raw: rawOf((field) => rawValue(po.rawHeader, field)),
    items: items
      .filter((item) => item.cancelledAt === null)
      .map((item) => ({
        poItemNo: item.poItemNo,
        description: item.description ?? "",
        materialCode: item.materialCode ?? "",
        unit: item.unit ?? "",
        ordQty: item.ordQty,
        rate: moneyToString(item.rateSource),
        lots: item.lots.map(({ lotNo, delyQty, delyDate, destCode }) => ({ lotNo, delyQty, delyDate, destCode })),
        drawingNo: item.drawingNo,
      })),
  };
}

/** A typed rate as money, or null when it is not an amount. */
export const rateOf = moneyOf;

/** An item's value, quantity × rate, as legacy showed it beside the line. */
export const itemValue = (item: Pick<FormItem, "ordQty" | "rate">): Money =>
  qtyValue(item.ordQty, rateOf(item.rate) ?? (0 as Money));

export const formTotal = (items: readonly FormItem[]): Money => sumMoney(items.map(itemValue));

/** The first cell of an item that is still to be typed, and its name in words. */
function missingCell(item: FormItem) {
  if (item.description.trim() === "") return ["description", "description"] as const;
  if (item.materialCode.trim() === "") return ["materialCode", "material code"] as const;
  if (item.unit.trim() === "") return ["unit", "unit"] as const;
  if (item.ordQty <= 0) return ["ordQty", "quantity"] as const;
  if ((rateOf(item.rate) ?? 0) <= 0) return ["rate", "rate"] as const;
  return null;
}

/** The legacy form's checks before saving: what is missing and the cell to go to; `null` when it may be saved. */
export function formError(values: FormValues, stored: readonly number[] = []) {
  if (values.poNumber.trim() === "") return { message: "Type the PO number.", field: "poNumber" } as const;
  if (values.poDate === "") return { message: "Type the PO date.", field: "poDate" } as const;
  if (usedItems(values.items, stored).length === 0) {
    return { message: "Type at least one item.", field: "items.0.description" } as const;
  }
  for (const [i, item] of values.items.entries()) {
    const missing = isEmptyRow(item, stored) ? null : missingCell(item);
    if (missing !== null) {
      return { message: `Item ${item.poItemNo}: type the ${missing[1]}.`, field: `items.${i}.${missing[0]}` } as const;
    }
  }
  return null;
}

/** What an edit keeps from the stored PO: the enquiry and the raw-header labels the form does not show. */
export type Stored = Pick<Detail["po"], "enquiry" | "rawHeader">;

const NOTHING_STORED: Stored = { enquiry: null, rawHeader: {} };

/** The create or update body. */
export function formBody(values: FormValues, stored: Stored = NOTHING_STORED): Body {
  return {
    poNumber: values.poNumber.trim(),
    poDate: values.poDate === "" ? null : values.poDate,
    enquiry: stored.enquiry,
    quotation: blankToNull(values.quotation),
    orderType: blankToNull(values.orderType),
    gemcNumber: blankToNull(values.gemcNumber),
    remarks: blankToNull(values.remarks),
    rawHeader: withRawValues(stored.rawHeader, {
      ...values.raw,
      gemcDate: values.gemcDate === "" ? "" : fmtDate(values.gemcDate),
    }),
    items: values.items.map((item) => ({
      poItemNo: item.poItemNo,
      materialCode: blankToNull(item.materialCode),
      description: blankToNull(item.description),
      drawingNo: item.drawingNo,
      unit: blankToNull(item.unit),
      ordQty: item.ordQty,
      rateSource: rateOf(item.rate) ?? (0 as Money),
      lots: item.lots,
    })),
  };
}
