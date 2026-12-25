// What the assistant can search (INV-122): the app's records as plain datasets, each field with a label people know and a
// note where its meaning is easy to get wrong. Values and lateness come from the domain (C2), as the screens show them.
import {
  citedInvoice,
  daysBetween,
  linePackets,
  type Money,
  qtyValue,
  srvLineShown,
  sumMoney,
} from "@senstosales/domain";
import { fmtFlagType, istDateOf } from "@senstosales/schemas";

import * as repo from "../../repositories/assistant.ts";
import {
  count,
  dataset,
  type Dataset,
  date,
  flag,
  FY,
  groupBy,
  ITEM_FIELDS,
  money,
  ofItem,
  ofOrder,
  ORDER_FIELDS,
  qty,
  rate,
  text,
} from "./fields.ts";
import { lots, orderItems, orders } from "./order-datasets.ts";
import type { Field, Opens } from "./query.ts";

const receiptLines = dataset(
  "One row per line of a BHEL receipt (SRV): what BHEL received, accepted and rejected. Count receipts with `count_records`: their numbers repeat every year.",
  {
    receipt: text("Receipt", "SRV number"),
    receipt_date: date("Receipt date"),
    financial_year: FY,
    order: ORDER_FIELDS.order,
    order_in_app: flag("Order in app", "false when BHEL received against an order that was never uploaded"),
    on_order_item: flag(
      "On an order item",
      "false when it matches no item of an order in the app; the orders and Home leave those lines out",
    ),
    item: ITEM_FIELDS.item,
    lot: count("Lot"),
    material_code: ITEM_FIELDS.material_code,
    description: ITEM_FIELDS.description,
    unit: ITEM_FIELDS.unit,
    division: text("Division"),
    received: qty("Received", "the app's totals add only lines with on_order_item true"),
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
          on_order_item: row.poItemId !== null,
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
    packets: count("Packets", "a line without a number counts as 1, as the invoice prints it"),
    value: money("Value", "sent × rate, without GST"),
    invoice: text(
      "Invoice",
      "as the challan prints it: the number typed on it, else the invoice made from it in the app; empty when not billed",
    ),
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
        packets: linesOf(row.dcId).reduce((sum, line) => sum + linePackets(line.packets), 0),
        value: sumMoney(linesOf(row.dcId).map((line) => qtyValue(line.dspQty, line.rate))),
        invoice: citedInvoice({ number: row.typedInvoiceNumber }, { number: row.invoiceNumber }).number,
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
    packets: count("Packets", "a line without a number counts as 1, as the invoice prints it"),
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
        packets: linePackets(row.packets),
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
    packets: count("Packets", "a line without a number counts as 1, as the invoice prints it"),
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
        packets: linePackets(row.packets),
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
