// The new challan's form state and the body it saves.
import { type IsoDate, type Qty, sumQty } from "@senstosales/domain";
import type { RouteOutput } from "@senstosales/schemas";

import { packetsError } from "../packets.ts";
import { isChanged } from "../../../lib/form-defaults.ts";
import { blankToNull, countOrNull, isCountText } from "../../../lib/text.ts";
import { todayIst } from "../../../lib/today.ts";

export type Dispatchable = RouteOutput<"dc.dispatchable">;
export type DispatchItem = Dispatchable["items"][number];

export interface DcFormValues {
  readonly number: string;
  readonly dcDate: IsoDate | "";
  /** `null` until the user types one: the GC follows the DC number and date (INV-26). */
  readonly gcNumber: string | null;
  readonly gcDate: IsoDate | "" | null;
  readonly consigneeName: string;
  readonly ourRef: string;
  /** The lot line the DC sheet prints, as typed; not a PO lot. */
  readonly lotNo: string;
  /** Dispatch quantity per dispatchable item, in its order. */
  readonly qty: readonly Qty[];
  /** Packets per dispatchable item, as typed; blank is none. */
  readonly packets: readonly string[];
  readonly notes: readonly { readonly text: string }[];
}

/** The printed DC has three lines for the user's notes. */
const NOTE_LINES = 3;

export const defaultsOf = (data: Dispatchable | null): DcFormValues => ({
  number: "",
  dcDate: todayIst(),
  gcNumber: null,
  gcDate: null,
  consigneeName: data?.defaults.consigneeName ?? "",
  ourRef: data?.defaults.ourRef ?? "",
  lotNo: data?.defaults.lotNo ?? "",
  qty: (data?.items ?? []).map(() => sumQty([])),
  packets: (data?.items ?? []).map(() => ""),
  notes: Array.from({ length: NOTE_LINES }, () => ({ text: "" })),
});

const written = (notes: DcFormValues["notes"]) => notes.filter((note) => note.text.trim() !== "");

/** Whether the user typed anything on the sheet: the order's own values, a blank note or a cleared GC cell are not. */
export const isTyped = (v: DcFormValues, data: Dispatchable | null): boolean =>
  isChanged(
    { ...v, gcNumber: v.gcNumber || null, gcDate: v.gcDate || null, notes: written(v.notes) },
    { ...defaultsOf(data), notes: [] },
  );

/**
 * The create body, or what is missing from the sheet and the field to go to. The body is the form over the
 * dispatchable defaults, with only the lines that have a quantity; quantities have no cap (INV-32, C6).
 */
export function dcCreateBody(data: Dispatchable, v: DcFormValues) {
  const number = v.number.trim();
  if (number === "") return { error: "Type the challan number.", field: "number" } as const;
  if (v.dcDate === "") return { error: "Type the challan date.", field: "dcDate" } as const;
  if (!v.qty.some((q) => q > 0)) return { error: "Type a quantity for at least one item.", field: "qty.0" } as const;
  const notCount = v.packets.findIndex((packets) => !isCountText(packets));
  if (notCount !== -1) return packetsError(data.items[notCount]?.poItemNo, notCount);
  const remarks = v.notes.map((n) => n.text.trim()).filter((n) => n !== "");
  return {
    ...data.defaults,
    poId: data.po.id,
    number,
    dcDate: v.dcDate,
    // A blank GC number or date becomes the DC's (INV-26).
    gcNumber: v.gcNumber === null ? null : blankToNull(v.gcNumber),
    gcDate: v.gcDate === "" ? null : v.gcDate,
    consigneeName: blankToNull(v.consigneeName),
    ourRef: blankToNull(v.ourRef),
    lotNo: blankToNull(v.lotNo),
    remarks: remarks.length === 0 ? null : remarks.join("\n\n"),
    items: data.items.flatMap((item, i) => {
      const dspQty = v.qty[i] ?? sumQty([]);
      return dspQty > 0 ? [{ poItemId: item.id, dspQty, packets: countOrNull(v.packets[i]) }] : [];
    }),
  };
}
