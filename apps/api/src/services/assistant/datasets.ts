// What the assistant can search (INV-122): the app's records as plain datasets, each field with a label people know and a
// note where its meaning is easy to get wrong. Values and lateness come from the domain (C2), as the screens show them.
import type { Db } from "@senstosales/db";
import {
  daysBetween,
  deliveryDue,
  type IsoDate,
  type Money,
  qtyValue,
  srvLineShown,
  sumMoney,
} from "@senstosales/domain";
import { fmtFlagType, istDateOf } from "@senstosales/schemas";

import * as repo from "../../repositories/assistant.ts";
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
const dataset = <const F extends Readonly<Record<string, Field>>>(
  about: string,
  fields: F,
  defaults: readonly (keyof F & string)[],
  load: (db: Db, today: IsoDate) => Promise<readonly Loaded<keyof F & string>[]>,
): Dataset => ({ about, fields, defaults, load });

const text = (label: string, note?: string): Field => ({ label, kind: "text", ...(note && { note }) });
const date = (label: string, note?: string): Field => ({ label, kind: "date", ...(note && { note }) });
const qty = (label: string, note?: string): Field => ({ label, kind: "qty", ...(note && { note }) });
const money = (label: string, note?: string): Field => ({ label, kind: "money", ...(note && { note }) });
const count = (label: string, note?: string): Field => ({ label, kind: "count", ...(note && { note }) });
const flag = (label: string, note?: string): Field => ({ label, kind: "flag", ...(note && { note }) });
const rate: Field = { label: "Rate", kind: "rate", note: "rupees per unit, without GST" };

const ORDER_FIELDS = {
  order: text("Order", "BHEL purchase order (PO) number"),
  order_date: date("Order date"),
  gemc_number: text("GEMC number", "empty when the order is not a GEMC (GeM) order"),
};
const ITEM_FIELDS = {
  item: count("Item", "item number in the order: 10, 20, …"),
  material_code: text("Material code"),
  description: text("Description"),
  drawing: text("Drawing number"),
  unit: text("Unit", "quantities of different units (NOS, KG, SET) must not be added together"),
};
const FY = text("Financial year", "April to March, written 2025-26");
const RECEIPT_NOTE = "goods BHEL has recorded as received (SRV)";

type OrderRow = { poId: string | null; poNumber: string | null; poDate: IsoDate | null; gemcNumber: string | null };
type ItemRow = Pick<
  Awaited<ReturnType<typeof repo.allOrderItems>>[number],
  "poItemNo" | "materialCode" | "description" | "drawingNo" | "unit"
>;

const ofOrder = (row: OrderRow) => ({
  order: row.poNumber,
  order_date: row.poDate,
  gemc_number: row.gemcNumber,
});
const ofItem = (row: ItemRow) => ({
  item: row.poItemNo,
  material_code: row.materialCode,
  description: row.description,
  drawing: row.drawingNo,
  unit: row.unit,
});

/** How many rows have each key. */
function counts<T>(rows: readonly T[], key: (row: T) => string | null): (id: string) => number {
  const by = new Map<string | null, number>();
  for (const row of rows) by.set(key(row), (by.get(key(row)) ?? 0) + 1);
  return (id) => by.get(id) ?? 0;
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): (id: string) => readonly T[] {
  const by = Map.groupBy(rows, key);
  return (id) => by.get(id) ?? [];
}

const packets = (rows: readonly { packets: number | null }[]) => rows.reduce((sum, row) => sum + (row.packets ?? 0), 0);

const orders = dataset(
  "One row per BHEL purchase order. Totals are over its items that are not cancelled.",
  {
    ...ORDER_FIELDS,
    buyer: text("Buyer"),
    status: text("Status", "Pending (not sent in full), Delivered (sent, not yet received in full) or Closed"),
    order_type: text("Order type"),
    enquiry: text("Enquiry"),
    quotation: text("Quotation"),
    remarks: text("Remarks"),
    items: count("Items"),
    ordered: qty("Ordered"),
    sent: qty("Sent", "dispatched on challans"),
    received: qty("Received", RECEIPT_NOTE),
    rejected: qty("Rejected", "rejected by BHEL"),
    left_to_send: qty("Left to send"),
    order_value: money("Order value", "as printed on the order, with GST on GEMC orders; empty when it prints none"),
    net_order_value: money("Net order value", "as printed on the order"),
    left_to_send_value: money("Value left to send", "left to send × rate, without GST"),
    billed: money("Billed", "total of its invoices, with GST"),
    challans: count("Challans"),
    invoices: count("Invoices"),
    receipts: count("Receipts"),
  },
  ["order", "order_date", "status", "items", "left_to_send", "left_to_send_value"],
  async (db) => {
    const [rows, items, challans, invoices, receiptLines] = await Promise.all([
      repo.allOrders(db),
      repo.allOrderItems(db),
      repo.allChallans(db),
      repo.allInvoices(db),
      repo.allReceiptLines(db),
    ]);
    const itemsOf = groupBy(
      items.filter((item) => item.status !== "Cancelled"),
      (item) => item.poId,
    );
    const invoicesOf = groupBy(invoices, (invoice) => invoice.poId);
    const challansOf = counts(challans, (challan) => challan.poId);
    const receipts = new Map(receiptLines.map((line) => [line.srvId, line]));
    const receiptsOf = counts([...receipts.values()], (line) => line.poId);
    return rows.map((row) => ({
      opens: { kind: "order", id: row.poId },
      orderId: row.poId,
      values: {
        ...ofOrder(row),
        buyer: row.buyerName,
        status: row.status,
        order_type: row.orderType,
        enquiry: row.enquiry,
        quotation: row.quotation,
        remarks: row.remarks,
        items: itemsOf(row.poId).length,
        ordered: row.ordQty,
        sent: row.dspQty,
        received: row.rcdQty,
        rejected: row.rejQty,
        left_to_send: row.balanceQty,
        order_value: row.poValue,
        net_order_value: row.netPoValue,
        left_to_send_value: sumMoney(itemsOf(row.poId).map((item) => qtyValue(item.balanceQty, item.rate))),
        billed: sumMoney(invoicesOf(row.poId).map((invoice) => invoice.total)),
        challans: challansOf(row.poId),
        invoices: invoicesOf(row.poId).length,
        receipts: receiptsOf(row.poId),
      },
    }));
  },
);

const orderItems = dataset(
  "One row per item of an order: what was ordered, sent, received, billed and is still left.",
  {
    ...ORDER_FIELDS,
    ...ITEM_FIELDS,
    status: text(
      "Status",
      "Pending (not sent in full), Delivered (sent, not yet received in full), Closed or Cancelled",
    ),
    ordered: qty("Ordered"),
    sent: qty("Sent", "dispatched on challans"),
    received: qty("Received", RECEIPT_NOTE),
    rejected: qty("Rejected", "rejected by BHEL"),
    left_to_send: qty("Left to send"),
    left_to_bill: qty("Left to bill", "sent but not yet on an invoice"),
    rate,
    ordered_value: money("Ordered value", "ordered × rate, without GST"),
    left_to_send_value: money("Value left to send", "left to send × rate, without GST"),
    left_to_bill_value: money("Value left to bill", "left to bill × rate, without GST"),
    first_due: date("First due date", "earliest delivery date of its lots"),
    last_due: date("Last due date"),
    late: flag("Late", "a delivery date has passed and the item is not sent in full"),
  },
  ["order", "item", "description", "unit", "ordered", "sent", "left_to_send", "status"],
  async (db, today) => {
    const [rows, lots] = await Promise.all([repo.allOrderItems(db), repo.allLots(db)]);
    const lotsOf = groupBy(lots, (lot) => lot.poItemId);
    return rows.map((row) => {
      const due = lotsOf(row.poItemId)
        .flatMap((lot) => lot.delyDate ?? [])
        .sort((a, b) => a.localeCompare(b));
      return {
        opens: { kind: "order", id: row.poId },
        orderId: row.poId,
        values: {
          ...ofOrder(row),
          ...ofItem(row),
          status: row.status,
          ordered: row.ordQty,
          sent: row.dspQty,
          received: row.rcdQty,
          rejected: row.rejQty,
          left_to_send: row.balanceQty,
          left_to_bill: row.uninvoicedQty,
          rate: row.rate,
          ordered_value: qtyValue(row.ordQty, row.rate),
          left_to_send_value: qtyValue(row.balanceQty, row.rate),
          left_to_bill_value: qtyValue(row.uninvoicedQty, row.rate),
          first_due: due[0] ?? null,
          last_due: due.at(-1) ?? null,
          late: due.some((day) => deliveryDue(day, today, row.status).overdue),
        },
      };
    });
  },
);

const lots = dataset(
  "One row per delivery lot of an order item: the delivery schedule. Quantities sent are kept per item, not per lot.",
  {
    ...ORDER_FIELDS,
    ...ITEM_FIELDS,
    lot: count("Lot"),
    lot_qty: qty("Lot quantity"),
    due: date("Due date", "delivery date"),
    entry_allowed: date("Entry allowed until"),
    destination: text("Destination code"),
    item_status: text("Item status", "Pending, Delivered, Closed or Cancelled"),
    item_left_to_send: qty("Item left to send", "the whole item's, repeated on each of its lots: never add it up here"),
    lot_value: money("Lot value", "lot quantity × rate, without GST"),
    days_to_due: count("Days to due date", "negative when the date has passed"),
    late: flag("Late", "the date has passed and the item is not sent in full"),
    due_soon: flag("Due soon", "due within 7 days and not sent in full"),
  },
  ["order", "item", "lot", "description", "lot_qty", "due", "days_to_due", "item_left_to_send"],
  async (db, today) =>
    (await repo.allLots(db)).map((row) => {
      const due = row.delyDate === null ? null : deliveryDue(row.delyDate, today, row.status);
      return {
        opens: { kind: "order", id: row.poId },
        orderId: row.poId,
        values: {
          ...ofOrder(row),
          ...ofItem(row),
          lot: row.lotNo,
          lot_qty: row.delyQty,
          due: row.delyDate,
          entry_allowed: row.entryAllowDate,
          destination: row.destCode,
          item_status: row.status,
          item_left_to_send: row.balanceQty,
          lot_value: qtyValue(row.delyQty, row.rate),
          days_to_due: due?.daysToDue ?? null,
          late: due?.overdue ?? false,
          due_soon: due?.dueSoon ?? false,
        },
      };
    }),
);

const receiptLines = dataset(
  "One row per line of a BHEL receipt (SRV): what BHEL received, accepted and rejected. Count receipts by distinct `receipt`.",
  {
    receipt: text("Receipt", "SRV number"),
    receipt_date: date("Receipt date"),
    financial_year: FY,
    order: ORDER_FIELDS.order,
    order_in_app: flag("Order in app", "false when BHEL received against an order that was never uploaded"),
    item: ITEM_FIELDS.item,
    lot: count("Lot"),
    material_code: ITEM_FIELDS.material_code,
    description: ITEM_FIELDS.description,
    unit: ITEM_FIELDS.unit,
    division: text("Division"),
    received: qty("Received"),
    accepted: qty("Accepted"),
    rejected: qty("Rejected"),
    challan_qty: qty("Challan quantity", "as BHEL wrote it"),
    received_value: money(
      "Received value",
      "received × rate, without GST; empty when the order item is not in the app",
    ),
    challan: text("Challan", "as BHEL wrote it"),
    challan_date: date("Challan date", "as BHEL wrote it"),
    invoice: text("Invoice", "as BHEL wrote it"),
    invoice_date: date("Invoice date", "as BHEL wrote it"),
    days_after_challan: count("Days after challan", "from the challan date BHEL wrote to the receipt date"),
    finance_date: date("Finance date", "when BHEL passed the receipt to finance"),
    credit_note: text("C-note number"),
    credit_note_date: date("C-note date"),
  },
  ["receipt", "receipt_date", "order", "item", "description", "received", "accepted", "rejected"],
  async (db) =>
    (await repo.allReceiptLines(db)).map((row) => {
      const shown = srvLineShown(row);
      return {
        opens: { kind: "receipt", id: row.srvId },
        orderId: row.poId,
        values: {
          receipt: row.srvNumber,
          receipt_date: row.srvDate,
          financial_year: row.financialYear,
          order: row.poNumber,
          order_in_app: row.poId !== null,
          item: row.poItemNo,
          lot: row.lotNo,
          material_code: row.materialCode,
          description: row.description,
          unit: row.unit,
          division: row.division,
          received: shown.rcdQty,
          accepted: shown.acceptedQty,
          rejected: shown.rejQty,
          challan_qty: row.challanQty,
          received_value: row.rate === null ? null : qtyValue(shown.rcdQty, row.rate),
          challan: row.challanNo,
          challan_date: row.challanDate,
          invoice: row.invoiceNo,
          invoice_date: row.invoiceDate,
          days_after_challan: row.challanDate === null ? null : daysBetween(row.challanDate, row.srvDate),
          finance_date: row.financeDate,
          credit_note: row.cnoteNo,
          credit_note_date: row.cnoteDate,
        },
      };
    }),
);

const CHALLAN_FIELDS = {
  challan: text("Challan", "delivery challan (DC) number; numbers restart every financial year"),
  challan_date: date("Challan date"),
  financial_year: FY,
  ...ORDER_FIELDS,
  consignee: text("Consignee"),
  department: text("Department"),
};

const challans = dataset(
  "One row per delivery challan (DC), which sends goods to BHEL. Each has one guarantee certificate (GC).",
  {
    ...CHALLAN_FIELDS,
    gc_number: text("GC number"),
    vehicle: text("Vehicle"),
    transporter: text("Transporter"),
    lr_number: text("LR number"),
    eway_bill: text("E-way bill"),
    remarks: text("Remarks"),
    lines: count("Items"),
    packets: count("Packets"),
    value: money("Value", "sent × rate, without GST"),
    invoice: text("Invoice", "the invoice made from it in the app, else the number typed on it; empty when not billed"),
    billed_in_app: flag("Billed in app", "an invoice was made from this challan"),
  },
  ["challan", "challan_date", "order", "lines", "value", "invoice"],
  async (db) => {
    const [rows, lines] = await Promise.all([repo.allChallans(db), repo.allChallanLines(db)]);
    const linesOf = groupBy(lines, (line) => line.dcId);
    return rows.map((row) => ({
      opens: { kind: "challan", id: row.dcId },
      orderId: row.poId,
      values: {
        challan: row.number,
        challan_date: row.dcDate,
        financial_year: row.financialYear,
        ...ofOrder(row),
        consignee: row.consigneeName,
        department: row.departmentNo,
        gc_number: row.gcNumber,
        vehicle: row.vehicleNo,
        transporter: row.transporter,
        lr_number: row.lrNo,
        eway_bill: row.ewayBillNo,
        remarks: row.remarks,
        lines: linesOf(row.dcId).length,
        packets: packets(linesOf(row.dcId)),
        value: sumMoney(linesOf(row.dcId).map((line) => qtyValue(line.dspQty, line.rate))),
        invoice: row.invoiceNumber ?? row.typedInvoiceNumber,
        billed_in_app: row.invoiceNumber !== null,
      },
    }));
  },
);

const challanItems = dataset(
  "One row per item line of a challan: what was sent, when.",
  {
    ...CHALLAN_FIELDS,
    ...ITEM_FIELDS,
    sent: qty("Sent"),
    packets: count("Packets"),
    rate,
    value: money("Value", "sent × rate, without GST"),
  },
  ["challan", "challan_date", "order", "item", "description", "sent", "unit"],
  async (db) =>
    (await repo.allChallanLines(db)).map((row) => ({
      opens: { kind: "challan", id: row.dcId },
      orderId: row.poId,
      values: {
        challan: row.number,
        challan_date: row.dcDate,
        financial_year: row.financialYear,
        ...ofOrder(row),
        consignee: row.consigneeName,
        department: row.departmentNo,
        ...ofItem(row),
        sent: row.dspQty,
        packets: row.packets,
        rate: row.rate,
        value: qtyValue(row.dspQty, row.rate),
      },
    })),
);

const TAX_FIELDS = {
  taxable: money("Taxable value", "without GST"),
  cgst: money("CGST"),
  sgst: money("SGST"),
  igst: money("IGST"),
  total: money("Total", "with GST"),
};
const INVOICE_FIELDS = {
  invoice: text("Invoice", "invoice number; numbers restart every financial year"),
  invoice_date: date("Invoice date"),
  financial_year: FY,
  ...ORDER_FIELDS,
  buyer: text("Buyer"),
};
const ofTax = (row: { taxable: Money; cgst: Money; sgst: Money; igst: Money; total: Money }) => ({
  taxable: row.taxable,
  cgst: row.cgst,
  sgst: row.sgst,
  igst: row.igst,
  total: row.total,
});

const invoices = dataset(
  "One row per invoice: the bills sent to BHEL. The app does not record payments.",
  {
    ...INVOICE_FIELDS,
    challan: text("Challan", "the challan it bills; empty when made straight from the order"),
    receipt: text("Receipt", "SRV number typed on it"),
    place_of_supply: text("Place of supply"),
    remarks: text("Remarks"),
    ...TAX_FIELDS,
  },
  ["invoice", "invoice_date", "order", "challan", "taxable", "total"],
  async (db) =>
    (await repo.allInvoices(db)).map((row) => ({
      opens: { kind: "invoice", id: row.invoiceId },
      orderId: row.poId,
      values: {
        invoice: row.number,
        invoice_date: row.invoiceDate,
        financial_year: row.financialYear,
        ...ofOrder(row),
        buyer: row.buyerName,
        challan: row.challanNumber,
        receipt: row.srvNo,
        place_of_supply: row.placeOfSupply,
        remarks: row.remarks,
        ...ofTax(row),
      },
    })),
);

const invoiceItems = dataset(
  "One row per item line of an invoice: what was billed.",
  {
    ...INVOICE_FIELDS,
    ...ITEM_FIELDS,
    hsn: text("HSN"),
    quantity: qty("Quantity"),
    packets: count("Packets"),
    rate,
    ...TAX_FIELDS,
  },
  ["invoice", "invoice_date", "order", "item", "description", "quantity", "rate", "total"],
  async (db) =>
    (await repo.allInvoiceLines(db)).map((row) => ({
      opens: { kind: "invoice", id: row.invoiceId },
      orderId: row.poId,
      values: {
        invoice: row.number,
        invoice_date: row.invoiceDate,
        financial_year: row.financialYear,
        ...ofOrder(row),
        buyer: row.buyerName,
        ...ofItem(row),
        hsn: row.hsn,
        quantity: row.qty,
        packets: row.packets,
        rate: row.rate,
        ...ofTax(row),
      },
    })),
);

const mismatches = dataset(
  "One row per mismatch the app found between an order, its challans, invoices and receipts.",
  {
    ...ORDER_FIELDS,
    type: text("Mismatch", "for example QTY MISMATCH, OVER DISPATCH, OVER INVOICE, DOC NUMBER CONFLICT"),
    status: text("Status", "open, or acknowledged once someone has checked it"),
    expected: text("Expected"),
    found: text("Found"),
    note: text("Note"),
    found_on: date("Found on"),
    checked_on: date("Checked on"),
  },
  ["order", "type", "status", "expected", "found", "found_on"],
  async (db) =>
    (await repo.allMismatches(db)).map((row) => ({
      opens: row.poId === null ? null : { kind: "order", id: row.poId },
      orderId: row.poId,
      values: {
        ...ofOrder(row),
        type: fmtFlagType(row.type),
        status: row.status,
        expected: row.details.expected,
        found: row.details.actual,
        note: row.note,
        found_on: istDateOf(row.openedAt),
        checked_on: row.acknowledgedAt === null ? null : istDateOf(row.acknowledgedAt),
      },
    })),
);

/** The history's entity names for the records a row can open. */
const HISTORY_OPENS: Readonly<Record<string, Opens["kind"]>> = {
  po: "order",
  srv: "receipt",
  dc: "challan",
  invoice: "invoice",
};

const history = dataset(
  "One row per change made in the app: who did what and when.",
  {
    changed_on: date("Date"),
    user: text("User"),
    action: text("Action", "for example po.ingest (order uploaded), dc.create, invoice.create, srv.delete"),
    record_type: text("Record type", "po, srv, dc, invoice, settings, …"),
  },
  ["changed_on", "user", "action", "record_type"],
  async (db) =>
    (await repo.allHistory(db)).map((row) => {
      const kind = HISTORY_OPENS[row.entityType];
      // A deleted record has nothing left to open.
      const opens = kind === undefined || row.action.endsWith(".delete") ? null : { kind, id: row.entityId };
      return {
        opens,
        orderId: null,
        values: { changed_on: istDateOf(row.at), user: row.actor, action: row.action, record_type: row.entityType },
      };
    }),
);

export const DATASETS: Readonly<Record<string, Dataset>> = {
  orders,
  order_items: orderItems,
  lots,
  receipt_lines: receiptLines,
  challans,
  challan_items: challanItems,
  invoices,
  invoice_items: invoiceItems,
  mismatches,
  history,
};

const KIND_WORDS: Readonly<Record<Field["kind"], string>> = {
  text: "text",
  count: "number",
  qty: "quantity",
  money: "rupees",
  rate: "rupees",
  date: "date",
  month: "month",
  flag: "yes/no",
  percent: "percent",
};

/** The datasets and their fields as the model reads them. */
export const GLOSSARY = Object.entries(DATASETS)
  .map(([name, { about, fields }]) => {
    const lines = Object.entries(fields).map(
      ([key, { label, kind, note }]) => `- ${key} (${KIND_WORDS[kind]}): ${[label, note].filter(Boolean).join(" — ")}`,
    );
    return [`## ${name}`, about, ...lines].join("\n");
  })
  .join("\n\n");
