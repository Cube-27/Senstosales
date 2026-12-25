// The invoice create form's data (SPEC-18 §2): its values, the totals it shows and the body it sends. A DC-sourced
// invoice carries the DC's lines at the DC qty and PO rate, which the form cannot change (INV-29); a PO-direct one
// carries the lines the user gave a quantity, uninvoiced shown but not enforced (INV-05, INV-31).
import { invoiceLineTax, invoiceTotals, type IsoDate, type LineTax, type Qty, sumQty } from "@senstosales/domain";
import type { RouteOutput } from "@senstosales/schemas";

import { mergeDefaults, sameValue } from "../../../lib/form-defaults.ts";
import { packetsError } from "../packets.ts";
import { blankToNull, countOrNull, isCountText } from "../../../lib/text.ts";

export type Preview = RouteOutput<"invoice.previewPo">;
type PreviewLine = Preview["lines"][number];

/** The header fields the form edits, as typed. */
export interface InvoiceFormValues {
  readonly number: string;
  readonly invoiceDate: IsoDate | "";
  readonly buyerName: string;
  readonly buyerAddress: string;
  readonly buyerGstin: string;
  readonly buyerState: string;
  readonly buyerStateCode: string;
  readonly gemcNumber: string;
  readonly gemcDate: IsoDate | "";
  readonly srvNo: string;
  readonly srvDate: IsoDate | "";
  readonly paymentTerms: string;
  readonly despatchDocNo: string;
  readonly transporter: string;
  readonly destination: string;
  readonly vehicleNo: string;
  readonly lrNo: string;
  readonly termsOfDelivery: string;
  /** PO-direct: the typed quantity per preview line, in its order. */
  readonly qty: readonly Qty[];
  /** Per preview line, as typed: the HSN (starting at the settings' default) and the packets. */
  readonly hsn: readonly string[];
  readonly packets: readonly string[];
}

type TextKey = Exclude<
  keyof InvoiceFormValues,
  "number" | "invoiceDate" | "gemcDate" | "srvDate" | "qty" | "hsn" | "packets"
>;

/** The form's start: the preview's header and no number (INV-27); PO-direct lines start at 0. */
export function formDefaults(preview: Preview | null, today: IsoDate | ""): InvoiceFormValues {
  const h = preview?.header;
  const text = (key: TextKey): string => h?.[key] ?? "";
  const date = (key: "gemcDate" | "srvDate"): IsoDate | "" => h?.[key] ?? "";
  return {
    number: "",
    invoiceDate: today,
    buyerName: text("buyerName"),
    buyerAddress: text("buyerAddress"),
    buyerGstin: text("buyerGstin"),
    buyerState: text("buyerState"),
    buyerStateCode: text("buyerStateCode"),
    gemcNumber: text("gemcNumber"),
    gemcDate: date("gemcDate"),
    srvNo: text("srvNo"),
    srvDate: date("srvDate"),
    paymentTerms: text("paymentTerms"),
    despatchDocNo: text("despatchDocNo"),
    transporter: text("transporter"),
    destination: text("destination"),
    vehicleNo: text("vehicleNo"),
    lrNo: text("lrNo"),
    termsOfDelivery: text("termsOfDelivery"),
    qty: (preview?.lines ?? []).map(() => sumQty([])),
    hsn: (preview?.lines ?? []).map((line) => line.hsn ?? ""),
    packets: (preview?.lines ?? []).map((line) => (line.packets === null ? "" : String(line.packets))),
  };
}

const BUYER = ["buyerName", "buyerAddress", "buyerGstin", "buyerState", "buyerStateCode"] as const;

/**
 * The sheet's values once a challan or an order is picked: its header and lines, but for what is typed already. A buyer
 * chosen or changed before stays whole, so one buyer's name never gets another's address.
 */
export function withPreview(typed: InvoiceFormValues, preview: Preview, today: IsoDate | ""): InvoiceFormValues {
  const before = formDefaults(null, today);
  const merged = mergeDefaults(typed, before, formDefaults(preview, today));
  if (BUYER.every((key) => sameValue(typed[key], before[key]))) return merged;
  const { buyerName, buyerAddress, buyerGstin, buyerState, buyerStateCode } = typed;
  return { ...merged, buyerName, buyerAddress, buyerGstin, buyerState, buyerStateCode };
}

/** Each line's invoiced quantity: the DC's when DC-sourced (locked, INV-29), else the typed one. */
export const lineQty = (line: PreviewLine, typed: Qty | undefined): Qty => line.qty ?? typed ?? sumQty([]);

/**
 * Each line's tax and the totals, from the one domain tax implementation (INV-41, C2): the totals the API stores on
 * save, never stored by the form.
 */
export function formTotals(preview: Preview | null, qty: readonly Qty[]): { lines: LineTax[]; totals: LineTax } {
  const lines =
    preview === null
      ? []
      : preview.lines.map((line, i) =>
          invoiceLineTax({
            qty: lineQty(line, qty[i]),
            rate: line.rate,
            cgstPct: preview.cgstPct,
            sgstPct: preview.sgstPct,
            gemc: preview.po.isGemc,
          }),
        );
  return { lines, totals: invoiceTotals(lines) };
}

/** The create body, or what is missing from the sheet and the field to go to. */
export function invoiceCreateBody(preview: Preview, v: InvoiceFormValues) {
  const number = v.number.trim();
  if (number === "") return { error: "Type the invoice number.", field: "number" } as const;
  if (v.buyerName.trim() === "") return { error: "Choose the buyer.", field: "buyerName" } as const;
  if (v.invoiceDate === "") return { error: "Type the invoice date.", field: "invoiceDate" } as const;
  const notCount = v.packets.findIndex((packets) => !isCountText(packets));
  if (notCount !== -1) return packetsError(preview.lines[notCount]?.poItemNo, notCount);
  const fields = {
    ...preview.header,
    number,
    invoiceDate: v.invoiceDate,
    buyerName: blankToNull(v.buyerName),
    buyerAddress: blankToNull(v.buyerAddress),
    buyerGstin: blankToNull(v.buyerGstin),
    buyerState: blankToNull(v.buyerState),
    buyerStateCode: blankToNull(v.buyerStateCode),
    gemcNumber: blankToNull(v.gemcNumber),
    gemcDate: v.gemcDate === "" ? null : v.gemcDate,
    srvNo: blankToNull(v.srvNo),
    srvDate: v.srvDate === "" ? null : v.srvDate,
    paymentTerms: blankToNull(v.paymentTerms),
    despatchDocNo: blankToNull(v.despatchDocNo),
    transporter: blankToNull(v.transporter),
    destination: blankToNull(v.destination),
    vehicleNo: blankToNull(v.vehicleNo),
    lrNo: blankToNull(v.lrNo),
    termsOfDelivery: blankToNull(v.termsOfDelivery),
  };
  const extras = (i: number) => ({ hsn: blankToNull(v.hsn[i] ?? ""), packets: countOrNull(v.packets[i]) });
  if (preview.dc !== null) {
    // Exactly the DC's lines at the DC qty and PO rate (INV-28, INV-29).
    const lines = preview.lines.flatMap(({ dcItemId, qty, rate }, i) =>
      dcItemId === null || qty === null ? [] : [{ dcItemId, qty, rate, ...extras(i) }],
    );
    return { ...fields, kind: "dc", dcId: preview.dc.id, lines } as const;
  }
  const lines = preview.lines.flatMap((line, i) => {
    const qty = v.qty[i] ?? sumQty([]);
    return qty > 0 ? [{ poItemId: line.poItemId, qty, ...extras(i) }] : [];
  });
  if (lines.length === 0) return { error: "Type a quantity for at least one item.", field: "qty.0" } as const;
  return { ...fields, kind: "direct", poId: preview.po.id, lines } as const;
}
