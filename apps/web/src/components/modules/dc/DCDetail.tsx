import { dcListTotals, qtyValue, sumQty } from "@senstosales/domain";
import type { RouteOutput } from "@senstosales/schemas";
import { fmtCount, fmtDate, fmtMoney, fmtQty, fmtRate } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { api, apiQuery, useInvalidate } from "../../../lib/api.ts";
import { useDownload } from "../../../lib/download.ts";
import { Edit, Invoice } from "../../../lib/icons.ts";
import {
  Button,
  DownloadButton,
  type LineColumn,
  materialTitle,
  PageHeader,
  QueryState,
  Sheet,
  SheetTable,
  SheetValue,
} from "../../common/index.ts";
import { dcDeleteReason } from "../delete-reasons.ts";
import { DeleteDocument } from "../DeleteDocument.tsx";
import { LinkedSrvs } from "../doc-screens.tsx";
import { DCHeaderEdit } from "./DCHeaderEdit.tsx";
import { Remark } from "./DCSheet.tsx";

type Detail = RouteOutput<"dc.detail">;
type Line = Detail["items"][number];
type PoItem = RouteOutput<"po.detail">["items"][number];

const COLUMNS: readonly LineColumn[] = [
  { label: "Sl. No.", width: "w-16", align: "center" },
  { label: "Description", align: "left" },
  { label: "Quantity", width: "w-28", align: "right" },
  { label: "Unit", width: "w-16", align: "center" },
  { label: "Packets", width: "w-24", align: "right" },
  { label: "Rate", width: "w-32", align: "right" },
  { label: "Value", width: "w-36", align: "right" },
];

/**
 * The DC's totals as the legacy page showed them (EC-38): dispatched and value over its lines, and received as each
 * line's PO item received, read from the PO; `null` until the PO has loaded.
 */
function dcTotals(lines: readonly Line[], poItems: readonly PoItem[] | undefined) {
  const item = new Map((poItems ?? []).map((i) => [i.id, i]));
  const none = sumQty([]);
  const { dspQty, rcdQty, value } = dcListTotals(
    lines.map((l) => ({
      ordQty: item.get(l.poItemId)?.ordQty ?? none,
      dspQty: l.dspQty,
      rcdQty: item.get(l.poItemId)?.rcdQty ?? none,
      rate: l.rate,
    })),
  );
  return { dspQty, value, rcdQty: poItems === undefined ? null : rcdQty };
}

/** The invoice the printed challan cites: the one the user filled in (EC-47), else the challan's own. */
function citedInvoice({ dc, invoice }: Readonly<Pick<Detail, "dc" | "invoice">>): string | null {
  const own = dc.invoiceNumber === null ? invoice : null;
  const number = dc.invoiceNumber ?? own?.number ?? null;
  const date = dc.invoiceDate ?? own?.date ?? null;
  if (number === null) return null;
  return date === null ? number : `${number}   Dt. ${fmtDate(date)}`;
}

/** The user's notes as the create form wrote them: one per blank-line-separated block. */
const remarkNotes = (remarks: string | null): string[] =>
  (remarks ?? "")
    .trim()
    .split("\n\n")
    .filter((note) => note.trim() !== "");

function SavedCells({ dc, po, invoice }: Readonly<Pick<Detail, "dc" | "po" | "invoice">>) {
  const order = (
    <Link to="/po/$id" params={{ id: po.id }} className="role-reference-link">
      {po.poNumber}
    </Link>
  );
  return (
    <>
      <div className="grid grid-cols-2 divide-x divide-sheet-line">
        <div>
          <SheetValue label="Your Order No." value={order} />
          <SheetValue label="Consignee" value={dc.consigneeName} />
          <SheetValue label="GC No." value={dc.gcNumber} />
          <SheetValue label="GC Date" value={fmtDate(dc.gcDate)} />
          <SheetValue label="Department" value={dc.departmentNo} />
        </div>
        <div>
          <SheetValue label="Challan No." value={dc.number} />
          <SheetValue label="Date" value={fmtDate(dc.dcDate)} />
          <SheetValue label="Our Ref" value={dc.ourRef} />
          <SheetValue label="Lot No." value={dc.lotNo} />
          <SheetValue label="GST Invoice No." value={citedInvoice({ dc, invoice }) ?? "Not made yet"} />
        </div>
      </div>
      <SheetValue label="Consignee Address" value={dc.consigneeAddress} />
    </>
  );
}

function SavedGrid({ items, gemc }: { readonly items: readonly Line[]; readonly gemc: boolean }) {
  return (
    <SheetTable columns={COLUMNS} empty={items.length === 0 ? "No items." : null}>
      {items.map((line) => (
        <tr key={line.id}>
          <SheetTable.Cell align="center">{line.poItemNo}</SheetTable.Cell>
          <SheetTable.Cell
            title={materialTitle(line.materialCode, line.description, line.drawingNo)}
            className="truncate"
          >
            {line.description || line.materialCode || "—"}
          </SheetTable.Cell>
          <SheetTable.Cell align="right">{fmtQty(line.dspQty)}</SheetTable.Cell>
          <SheetTable.Cell align="center">{line.unit ?? "—"}</SheetTable.Cell>
          <SheetTable.Cell align="right">{line.packets ?? "—"}</SheetTable.Cell>
          <SheetTable.Cell align="right">{fmtRate(line.rate, { gemc })}</SheetTable.Cell>
          <SheetTable.Cell align="right">{fmtMoney(qtyValue(line.dspQty, line.rate), { gemc })}</SheetTable.Cell>
        </tr>
      ))}
    </SheetTable>
  );
}

/** The numbered remarks, as the challan prints them. */
function SavedRemarks({ dc, invoice, value }: Pick<Detail, "dc" | "invoice"> & { readonly value: string }) {
  const bill = citedInvoice({ dc, invoice }) ?? "(filled in when the invoice is made)";
  return (
    <section aria-label="Remarks">
      <ul>
        <Remark no={1}>{`GST Bill No. ${bill}`}</Remark>
        <Remark no={2}>{`Guarantee Certificate No. ${dc.gcNumber}   Dt. ${fmtDate(dc.gcDate)}`}</Remark>
        <Remark no={3}>{`Dimension Report ${dc.ourRef ?? ""}`.trim()}</Remark>
        {remarkNotes(dc.remarks).map((note, i) => (
          <Remark key={`${i}-${note}`} no={4 + i}>
            {note}
          </Remark>
        ))}
        <Remark no={null}>{`Consignment Value of BHEL PO ${value}`}</Remark>
      </ul>
    </section>
  );
}

/** One invoice per DC (INV-28): the page's main button makes it, or opens the one there is. */
function InvoiceButton({ dc, invoice }: Readonly<Pick<Detail, "dc" | "invoice">>) {
  return (
    <Button size="sm" asChild>
      {invoice === null ? (
        <Link to="/invoice/create" search={{ dc: dc.id }}>
          <Invoice aria-hidden />
          Make invoice
        </Link>
      ) : (
        <Link to="/invoice/$id" params={{ id: invoice.id }}>
          <Invoice aria-hidden />
          {`Open invoice ${invoice.number}`}
        </Link>
      )}
    </Button>
  );
}

function DCDetailView({ data }: { readonly data: Detail }) {
  const { dc, po, items, invoice, srvs } = data;
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const download = useDownload();
  const poDetail = useQuery(apiQuery("po.detail", { params: { id: po.id } }));
  const [editing, setEditing] = useState(false);
  const totals = dcTotals(items, poDetail.data?.items);
  const value = fmtMoney(totals.value, { gemc: po.isGemc });

  async function remove() {
    await api.request("dc.delete", { params: { id: dc.id } });
    // Leave first, so the deleted DC's page is not refetched.
    await navigate({ to: "/dc" });
    void invalidate("dc", "po");
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={`Delivery challan ${dc.number}`}
        backTo="/dc"
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span>{`${fmtCount(items.length)} ${items.length === 1 ? "item" : "items"}`}</span>
            <span className="opacity-40">•</span>
            <span>{`Sent ${fmtQty(totals.dspQty)}`}</span>
            <span className="opacity-40">•</span>
            <span>{`Received ${totals.rcdQty === null ? "—" : fmtQty(totals.rcdQty)}`}</span>
            <span className="opacity-40">•</span>
            <span>{`Value ${value}`}</span>
            <LinkedSrvs srvs={srvs} />
          </span>
        }
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <DeleteDocument name={`challan ${dc.number}`} blocked={dcDeleteReason(data)} remove={remove} />
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              <Edit aria-hidden />
              Change details
            </Button>
            <DownloadButton
              busy={download.busy === "dc"}
              onClick={() =>
                void download.run("dc", `Challan ${dc.number}`, () =>
                  api.request("dc.excel", { params: { id: dc.id } }),
                )
              }
            >
              Challan Excel
            </DownloadButton>
            <DownloadButton
              busy={download.busy === "gc"}
              onClick={() =>
                void download.run("gc", `GC ${dc.gcNumber}`, () => api.request("dc.gcExcel", { params: { id: dc.id } }))
              }
            >
              GC Excel
            </DownloadButton>
            <InvoiceButton dc={dc} invoice={invoice} />
          </div>
        }
      />
      <Sheet title="DELIVERY CHALLAN" heading={dc.supplierName}>
        <SavedCells {...data} />
        <SavedGrid items={items} gemc={po.isGemc} />
        <SavedRemarks dc={dc} invoice={invoice} value={value} />
      </Sheet>
      <DCHeaderEdit dc={dc} open={editing} onClose={() => setEditing(false)} />
    </div>
  );
}

/** `/dc/:id` (SPEC-18 §2): the DC as its sheet, linked invoice and SRVs, downloads, header edit and delete. */
export function DCDetail({ id }: { readonly id: string }) {
  const detail = useQuery(apiQuery("dc.detail", { params: { id } }));
  if (!detail.data) return <QueryState error={detail.error} />;
  return <DCDetailView data={detail.data} />;
}
