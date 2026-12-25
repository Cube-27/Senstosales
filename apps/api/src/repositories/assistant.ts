// The assistant's reads (ARCHITECTURE §9): each business table whole, with the numbers of the documents it belongs to.
// Plain rows; the assistant's datasets add values through the domain and filter and total them (C2). Reads only.
import type { Db } from "@senstosales/db";
import {
  auditLog,
  buyer,
  dc,
  dcItem,
  invoice,
  invoiceItem,
  po,
  poItem,
  poLot,
  reconciliationIssue,
  srv,
  srvItem,
} from "@senstosales/db";
import { eq, max } from "drizzle-orm";

/** The order a row belongs to. */
const ORDER = { poId: po.id, poNumber: po.poNumber, poDate: po.poDate, gemcNumber: po.gemcNumber };

/** The order item a document line is for. */
const ITEM = {
  poItemNo: poItem.poItemNo,
  materialCode: poItem.materialCode,
  description: poItem.description,
  drawingNo: poItem.drawingNo,
  unit: poItem.unit,
};

/** The date of the newest document of each kind; null when there is none. */
export async function newestDates(db: Db) {
  const [[order], [challan], [bill], [receipt]] = await Promise.all([
    db.query(db.build.select({ date: max(po.poDate) }).from(po)),
    db.query(db.build.select({ date: max(dc.dcDate) }).from(dc)),
    db.query(db.build.select({ date: max(invoice.invoiceDate) }).from(invoice)),
    db.query(db.build.select({ date: max(srv.srvDate) }).from(srv)),
  ]);
  return {
    order: order?.date ?? null,
    challan: challan?.date ?? null,
    invoice: bill?.date ?? null,
    receipt: receipt?.date ?? null,
  };
}

export const allOrders = (db: Db) =>
  db.query(
    db.build
      .select({
        ...ORDER,
        buyerName: buyer.unitName,
        enquiry: po.enquiry,
        quotation: po.quotation,
        orderType: po.orderType,
        poValue: po.poValue,
        netPoValue: po.netPoValue,
        remarks: po.remarks,
        status: po.status,
        ordQty: po.ordQty,
        dspQty: po.dspQty,
        rcdQty: po.rcdQty,
        rejQty: po.rejQty,
        balanceQty: po.balanceQty,
      })
      .from(po)
      .leftJoin(buyer, eq(buyer.id, po.buyerId)),
  );

export const allOrderItems = (db: Db) =>
  db.query(
    db.build
      .select({
        ...ORDER,
        ...ITEM,
        poItemId: poItem.id,
        status: poItem.status,
        rate: poItem.rate,
        ordQty: poItem.ordQty,
        dspQty: poItem.dspQty,
        rcdQty: poItem.rcdQty,
        rejQty: poItem.rejQty,
        balanceQty: poItem.balanceQty,
        uninvoicedQty: poItem.uninvoicedQty,
      })
      .from(poItem)
      .innerJoin(po, eq(po.id, poItem.poId)),
  );

export const allLots = (db: Db) =>
  db.query(
    db.build
      .select({
        ...ORDER,
        ...ITEM,
        poItemId: poItem.id,
        status: poItem.status,
        rate: poItem.rate,
        balanceQty: poItem.balanceQty,
        lotNo: poLot.lotNo,
        delyQty: poLot.delyQty,
        delyDate: poLot.delyDate,
        entryAllowDate: poLot.entryAllowDate,
        destCode: poLot.destCode,
      })
      .from(poLot)
      .innerJoin(poItem, eq(poItem.id, poLot.poItemId))
      .innerJoin(po, eq(po.id, poItem.poId)),
  );

/** Receipt lines; a receipt whose order or item is not in the app has no order or item (INV-40). */
export const allReceiptLines = (db: Db) =>
  db.query(
    db.build
      .select({
        srvId: srv.id,
        srvNumber: srv.srvNumber,
        srvDate: srv.srvDate,
        financialYear: srv.financialYear,
        poNumber: srv.poNumber,
        poId: srv.poId,
        poItemId: srvItem.poItemId,
        poItemNo: srvItem.poItemNo,
        materialCode: srvItem.materialCode,
        description: poItem.description,
        unit: srvItem.unit,
        rate: poItem.rate,
        lotNo: srvItem.lotNo,
        division: srvItem.division,
        rcdQty: srvItem.rcdQty,
        acceptedQty: srvItem.acceptedQty,
        rejQty: srvItem.rejQty,
        challanQty: srvItem.challanQty,
        challanNo: srvItem.challanNo,
        challanDate: srvItem.challanDate,
        invoiceNo: srvItem.invoiceNo,
        invoiceDate: srvItem.invoiceDate,
        financeDate: srvItem.financeDate,
        cnoteNo: srvItem.cnoteNo,
        cnoteDate: srvItem.cnoteDate,
      })
      .from(srvItem)
      .innerJoin(srv, eq(srv.id, srvItem.srvId))
      .leftJoin(poItem, eq(poItem.id, srvItem.poItemId)),
  );

export const allChallans = (db: Db) =>
  db.query(
    db.build
      .select({
        ...ORDER,
        dcId: dc.id,
        number: dc.number,
        dcDate: dc.dcDate,
        financialYear: dc.financialYear,
        gcNumber: dc.gcNumber,
        departmentNo: dc.departmentNo,
        consigneeName: dc.consigneeName,
        vehicleNo: dc.vehicleNo,
        transporter: dc.transporter,
        lrNo: dc.lrNo,
        ewayBillNo: dc.ewayBillNo,
        remarks: dc.remarks,
        typedInvoiceNumber: dc.invoiceNumber,
        invoiceNumber: invoice.number,
      })
      .from(dc)
      .innerJoin(po, eq(po.id, dc.poId))
      .leftJoin(invoice, eq(invoice.dcId, dc.id)),
  );

export const allChallanLines = (db: Db) =>
  db.query(
    db.build
      .select({
        ...ORDER,
        ...ITEM,
        dcId: dc.id,
        number: dc.number,
        dcDate: dc.dcDate,
        financialYear: dc.financialYear,
        departmentNo: dc.departmentNo,
        consigneeName: dc.consigneeName,
        rate: poItem.rate,
        dspQty: dcItem.dspQty,
        packets: dcItem.packets,
      })
      .from(dcItem)
      .innerJoin(dc, eq(dc.id, dcItem.dcId))
      .innerJoin(po, eq(po.id, dc.poId))
      .innerJoin(poItem, eq(poItem.id, dcItem.poItemId)),
  );

export const allInvoices = (db: Db) =>
  db.query(
    db.build
      .select({
        ...ORDER,
        gemcNumber: invoice.gemcNumber,
        invoiceId: invoice.id,
        number: invoice.number,
        invoiceDate: invoice.invoiceDate,
        financialYear: invoice.financialYear,
        challanNumber: dc.number,
        buyerName: invoice.buyerName,
        placeOfSupply: invoice.placeOfSupply,
        srvNo: invoice.srvNo,
        remarks: invoice.remarks,
        taxable: invoice.taxable,
        cgst: invoice.cgst,
        sgst: invoice.sgst,
        igst: invoice.igst,
        total: invoice.total,
      })
      .from(invoice)
      .innerJoin(po, eq(po.id, invoice.poId))
      .leftJoin(dc, eq(dc.id, invoice.dcId)),
  );

export const allInvoiceLines = (db: Db) =>
  db.query(
    db.build
      .select({
        ...ORDER,
        ...ITEM,
        // The invoice's own, which may be edited apart from the order's.
        gemcNumber: invoice.gemcNumber,
        invoiceId: invoice.id,
        number: invoice.number,
        invoiceDate: invoice.invoiceDate,
        financialYear: invoice.financialYear,
        buyerName: invoice.buyerName,
        hsn: invoiceItem.hsn,
        qty: invoiceItem.qty,
        packets: invoiceItem.packets,
        rate: invoiceItem.rate,
        taxable: invoiceItem.taxable,
        cgst: invoiceItem.cgst,
        sgst: invoiceItem.sgst,
        igst: invoiceItem.igst,
        total: invoiceItem.total,
      })
      .from(invoiceItem)
      .innerJoin(invoice, eq(invoice.id, invoiceItem.invoiceId))
      .innerJoin(po, eq(po.id, invoice.poId))
      .innerJoin(poItem, eq(poItem.id, invoiceItem.poItemId)),
  );

export const allMismatches = (db: Db) =>
  db.query(
    db.build
      .select({
        ...ORDER,
        type: reconciliationIssue.type,
        status: reconciliationIssue.status,
        details: reconciliationIssue.details,
        note: reconciliationIssue.note,
        openedAt: reconciliationIssue.openedAt,
        acknowledgedAt: reconciliationIssue.acknowledgedAt,
      })
      .from(reconciliationIssue)
      .leftJoin(po, eq(po.id, reconciliationIssue.poId)),
  );

/** Who did what and when; the changed values stay out, since a page of them would not fit a question. */
export const allHistory = (db: Db) =>
  db.query(
    db.build
      .select({
        at: auditLog.at,
        actor: auditLog.actor,
        action: auditLog.action,
        entityType: auditLog.entityType,
        entityId: auditLog.entityId,
      })
      .from(auditLog),
  );
