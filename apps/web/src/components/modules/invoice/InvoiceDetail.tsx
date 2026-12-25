import { invoiceTotals, sumQty } from "@senstosales/domain";
import { fmtCount, fmtDate, fmtMoney, fmtQty, type RouteOutput } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { api, apiQuery, useInvalidate } from "../../../lib/api.ts";
import { useDownload } from "../../../lib/download.ts";
import { Edit } from "../../../lib/icons.ts";
import { Button, DownloadButton, PageHeader, QueryState, Sheet, SheetTable, SheetValue } from "../../common/index.ts";
import { invoiceDeleteReason } from "../delete-reasons.ts";
import { DeleteDocument } from "../DeleteDocument.tsx";
import { LinkedSrvs } from "../doc-screens.tsx";
import { InvoiceHeaderEdit } from "./InvoiceHeaderEdit.tsx";
import { AmountInWords, CellPair, invoiceColumns, InvoiceRow, InvoiceTop, InvoiceTotalRow } from "./InvoiceSheet.tsx";
import { BuyerValues, ChallanLink, OrderLink, SupplierBlock } from "./parties.tsx";

type Detail = RouteOutput<"invoice.detail">;

/** The saved invoice's top cells, in the places they are typed in. */
function SavedCells({ invoice, po, dc }: Readonly<Pick<Detail, "invoice" | "po" | "dc">>) {
  return (
    <InvoiceTop
      parties={
        <>
          <SupplierBlock supplier={invoice} />
          <BuyerValues invoice={invoice} />
        </>
      }
    >
      <CellPair>
        <SheetValue label="Invoice No." value={invoice.number} />
        <SheetValue label="Dated" value={fmtDate(invoice.invoiceDate)} />
      </CellPair>
      <CellPair>
        <SheetValue label="GEMC No" value={invoice.gemcNumber} />
        <SheetValue label="GEMC Date" value={fmtDate(invoice.gemcDate)} />
      </CellPair>
      <CellPair>
        <SheetValue label="Challan No" value={<ChallanLink dc={dc} />} />
        <SheetValue label="Challan Date" value={fmtDate(dc?.date ?? null)} />
      </CellPair>
      <CellPair>
        <SheetValue label="Buyer's Order No." value={<OrderLink po={po} />} />
        <SheetValue label="Order Date" value={fmtDate(invoice.buyersOrderDate)} />
      </CellPair>
      <CellPair>
        <SheetValue label="Despatch Document No." value={invoice.despatchDocNo} />
        <SheetValue label="Terms of Payment" value={invoice.paymentTerms} />
      </CellPair>
      <CellPair>
        <SheetValue label="SRV No" value={invoice.srvNo} />
        <SheetValue label="SRV Dt." value={fmtDate(invoice.srvDate)} />
      </CellPair>
      <CellPair>
        <SheetValue label="Despatched through" value={invoice.transporter} />
        <SheetValue label="Destination" value={invoice.destination} />
      </CellPair>
      <CellPair>
        <SheetValue label="Vehicle No" value={invoice.vehicleNo} />
        <SheetValue label="LR No" value={invoice.lrNo} />
      </CellPair>
      <SheetValue label="Terms of Delivery" value={invoice.termsOfDelivery} />
    </InvoiceTop>
  );
}

function SavedGrid({ invoice, po, items }: Readonly<Pick<Detail, "invoice" | "po" | "items">>) {
  return (
    <SheetTable columns={invoiceColumns(invoice)} empty={items.length === 0 ? "No items." : null}>
      {items.map((line) => (
        <InvoiceRow key={line.id} line={line} tax={line} gemc={po.isGemc}>
          <SheetTable.Cell align="center">{line.hsn ?? "—"}</SheetTable.Cell>
          <SheetTable.Cell align="right">{line.packets ?? "—"}</SheetTable.Cell>
          <SheetTable.Cell align="right">{fmtQty(line.qty)}</SheetTable.Cell>
        </InvoiceRow>
      ))}
      <InvoiceTotalRow qty={sumQty(items.map((line) => line.qty))} totals={invoiceTotals(items)} gemc={po.isGemc} />
    </SheetTable>
  );
}

function InvoiceDetailView({ data }: { readonly data: Detail }) {
  const { invoice, po, items, srvs } = data;
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const download = useDownload();
  const [editing, setEditing] = useState(false);

  async function remove() {
    await api.request("invoice.delete", { params: { id: invoice.id } });
    // Leave first, so the deleted invoice's page is not refetched.
    await navigate({ to: "/invoice" });
    void invalidate("invoice", "dc", "po");
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={`Invoice ${invoice.number}`}
        backTo="/invoice"
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span>{`${fmtCount(items.length)} ${items.length === 1 ? "item" : "items"}`}</span>
            <span className="opacity-40">•</span>
            <span>{`Total ${fmtMoney(invoice.total, { gemc: po.isGemc })}`}</span>
            <LinkedSrvs srvs={srvs} />
          </span>
        }
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <DeleteDocument name={`invoice ${invoice.number}`} blocked={invoiceDeleteReason(data)} remove={remove} />
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              <Edit aria-hidden />
              Change details
            </Button>
            <DownloadButton
              main
              busy={download.busy === "invoice"}
              onClick={() =>
                void download.run("invoice", `Invoice ${invoice.number}`, () =>
                  api.request("invoice.excel", { params: { id: invoice.id } }),
                )
              }
            >
              Invoice Excel
            </DownloadButton>
          </div>
        }
      />
      <Sheet title="TAX INVOICE">
        <SavedCells {...data} />
        <SavedGrid {...data} />
        <AmountInWords total={invoice.total} />
      </Sheet>
      <InvoiceHeaderEdit invoice={invoice} open={editing} onClose={() => setEditing(false)} />
    </div>
  );
}

/** `/invoice/:id` (SPEC-18 §2): the invoice as its sheet, linked SRVs, header edit, delete with reason, Excel. */
export function InvoiceDetail({ id }: { readonly id: string }) {
  const detail = useQuery(apiQuery("invoice.detail", { params: { id } }));
  if (!detail.data) return <QueryState error={detail.error} />;
  return <InvoiceDetailView data={detail.data} />;
}
