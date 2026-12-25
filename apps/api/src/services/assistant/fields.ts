// How the assistant's datasets are put together: the kinds of fields, and the fields many of them share.
import type { Db } from "@senstosales/db";
import type { IsoDate } from "@senstosales/domain";

import type * as repo from "../../repositories/assistant.ts";
import type { Field, Fields, Opens, Row, Value } from "./query.ts";

export interface Dataset {
  readonly about: string;
  readonly fields: Fields;
  /** The columns of a plain list that names none. */
  readonly defaults: readonly string[];
  load(db: Db, today: IsoDate): Promise<readonly Row[]>;
}

interface Loaded<K extends string> {
  readonly values: Readonly<Record<K, Value>>;
  readonly opens: Opens | null;
  readonly orderId: string | null;
}

/** Ties a dataset's rows to its declared fields, so a field without a value (or the reverse) does not compile. */
export const dataset = <const F extends Readonly<Record<string, Field>>>(
  about: string,
  fields: F,
  defaults: readonly (keyof F & string)[],
  load: (db: Db, today: IsoDate) => Promise<readonly Loaded<keyof F & string>[]>,
): Dataset => ({ about, fields, defaults, load });

export const text = (label: string, note?: string): Field => ({ label, kind: "text", ...(note && { note }) });
export const date = (label: string, note?: string): Field => ({ label, kind: "date", ...(note && { note }) });
export const qty = (label: string, note?: string): Field => ({ label, kind: "qty", ...(note && { note }) });
export const money = (label: string, note?: string): Field => ({ label, kind: "money", ...(note && { note }) });
export const count = (label: string, note?: string): Field => ({ label, kind: "count", ...(note && { note }) });
export const flag = (label: string, note?: string): Field => ({ label, kind: "flag", ...(note && { note }) });
export const rate: Field = { label: "Rate", kind: "rate", note: "rupees per unit, without GST" };

export const ORDER_FIELDS = {
  order: text("Order", "BHEL purchase order (PO) number"),
  order_date: date("Order date"),
  gemc_number: text("GEMC number", "empty when the order is not a GEMC (GeM) order"),
};
export const ITEM_FIELDS = {
  item: count("Item", "item number in the order: 10, 20, …"),
  material_code: text("Material code"),
  description: text("Description"),
  drawing: text("Drawing number"),
  unit: text("Unit", "quantities of different units (NOS, KG, SET) must not be added together"),
};
export const FY = text("Financial year", "April to March, written 2025-26");

type OrderRow = { poId: string | null; poNumber: string | null; poDate: IsoDate | null; gemcNumber: string | null };
type ItemRow = Pick<
  Awaited<ReturnType<typeof repo.allOrderItems>>[number],
  "poItemNo" | "materialCode" | "description" | "drawingNo" | "unit"
>;

export const ofOrder = (row: OrderRow) => ({
  order: row.poNumber,
  order_date: row.poDate,
  gemc_number: row.gemcNumber,
});
export const ofItem = (row: ItemRow) => ({
  item: row.poItemNo,
  material_code: row.materialCode,
  description: row.description,
  drawing: row.drawingNo,
  unit: row.unit,
});

export function groupBy<T>(rows: readonly T[], key: (row: T) => string | null): (id: string) => readonly T[] {
  const by = Map.groupBy(rows, key);
  return (id) => by.get(id) ?? [];
}
