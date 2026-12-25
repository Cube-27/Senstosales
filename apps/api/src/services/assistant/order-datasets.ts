// The assistant's datasets of orders, their items and their delivery lots.
import { deliveryDue, type IsoDate, leadTimeDays, qtyValue, sentNotBilledQty, sumMoney } from "@senstosales/domain";

import * as repo from "../../repositories/assistant.ts";
import {
  count,
  dataset,
  date,
  flag,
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

const RECEIPT_NOTE = "goods BHEL has recorded as received (SRV)";
const SENT_NOTE = "sent through this app; goods sent before the app was used are missing, so compare with received";
const LATE_NOTE = "a delivery date has passed and the goods are not sent in full";

/** How many rows have each key. */
function counts<T>(rows: readonly T[], key: (row: T) => string | null): (id: string) => number {
  const by = new Map<string | null, number>();
  for (const row of rows) by.set(key(row), (by.get(key(row)) ?? 0) + 1);
  return (id) => by.get(id) ?? 0;
}

type Lot = Awaited<ReturnType<typeof repo.allLots>>[number];

/** The delivery dates of some lots, earliest first, and whether one has passed unsent. */
function schedule(lots: readonly Lot[], today: IsoDate) {
  const due = lots.flatMap((lot) => lot.delyDate ?? []).sort((a, b) => a.localeCompare(b));
  return {
    first_due: due[0] ?? null,
    last_due: due.at(-1) ?? null,
    late: lots.some((lot) => lot.delyDate !== null && deliveryDue(lot.delyDate, today, lot.status).overdue),
  };
}

export const orders = dataset(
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
    sent: qty("Sent", SENT_NOTE),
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
    first_receipt: date("First receipt"),
    days_to_first_receipt: count(
      "Days to first receipt",
      "from order date to first receipt; its average is Home's order to receipt time",
    ),
    first_due: date("First due date", "earliest delivery date of its lots"),
    last_due: date("Last due date"),
    late: flag("Late", LATE_NOTE),
  },
  ["order", "order_date", "status", "items", "left_to_send", "left_to_send_value"],
  async (db, today) => {
    const [rows, items, lots, challans, invoices, receiptLines] = await Promise.all([
      repo.allOrders(db),
      repo.allOrderItems(db),
      repo.allLots(db),
      repo.allChallans(db),
      repo.allInvoices(db),
      repo.allReceiptLines(db),
    ]);
    const itemsOf = groupBy(
      items.filter((item) => item.status !== "Cancelled"),
      (item) => item.poId,
    );
    const lotsOf = groupBy(lots, (lot) => lot.poId);
    const invoicesOf = groupBy(invoices, (invoice) => invoice.poId);
    const challansOf = counts(challans, (challan) => challan.poId);
    const receipts = new Map(receiptLines.map((line) => [line.srvId, line]));
    const receiptsOf = counts([...receipts.values()], (line) => line.poId);
    const firstReceipts = new Map<string | null, IsoDate>();
    for (const { poId, srvDate } of receipts.values()) {
      const first = firstReceipts.get(poId);
      if (first === undefined || srvDate < first) firstReceipts.set(poId, srvDate);
    }
    const daysTo = (first: IsoDate | null, row: { poDate: IsoDate | null }) =>
      first === null || row.poDate === null ? null : leadTimeDays(row.poDate, first);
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
        first_receipt: firstReceipts.get(row.poId) ?? null,
        days_to_first_receipt: daysTo(firstReceipts.get(row.poId) ?? null, row),
        ...schedule(lotsOf(row.poId), today),
      },
    }));
  },
);

export const orderItems = dataset(
  "One row per item of an order: what was ordered, sent, received, billed and is still left.",
  {
    ...ORDER_FIELDS,
    ...ITEM_FIELDS,
    status: text(
      "Status",
      "Pending (not sent in full), Delivered (sent, not yet received in full), Closed or Cancelled",
    ),
    ordered: qty("Ordered"),
    sent: qty("Sent", SENT_NOTE),
    received: qty("Received", RECEIPT_NOTE),
    rejected: qty("Rejected", "rejected by BHEL"),
    left_to_send: qty("Left to send"),
    left_to_bill: qty("Left to bill", "ordered − billed, so it includes goods not sent yet"),
    sent_not_billed: qty("Sent, not billed", "sent and on no invoice yet"),
    rate,
    ordered_value: money("Ordered value", "ordered × rate, without GST"),
    left_to_send_value: money("Value left to send", "left to send × rate, without GST"),
    left_to_bill_value: money("Value left to bill", "left to bill × rate, without GST"),
    sent_not_billed_value: money("Value sent, not billed", "sent, not billed × rate, without GST"),
    first_due: date("First due date", "earliest delivery date of its lots"),
    last_due: date("Last due date"),
    late: flag("Late", LATE_NOTE),
  },
  ["order", "item", "description", "unit", "ordered", "sent", "left_to_send", "status"],
  async (db, today) => {
    const [rows, lots] = await Promise.all([repo.allOrderItems(db), repo.allLots(db)]);
    const lotsOf = groupBy(lots, (lot) => lot.poItemId);
    return rows.map((row) => {
      const unbilled = sentNotBilledQty(row);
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
          sent_not_billed: unbilled,
          rate: row.rate,
          ordered_value: qtyValue(row.ordQty, row.rate),
          left_to_send_value: qtyValue(row.balanceQty, row.rate),
          left_to_bill_value: qtyValue(row.uninvoicedQty, row.rate),
          sent_not_billed_value: qtyValue(unbilled, row.rate),
          ...schedule(lotsOf(row.poItemId), today),
        },
      };
    });
  },
);

export const lots = dataset(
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
