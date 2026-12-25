// The invoice's sheet, laid out as the printed TAX INVOICE (SPEC-12 §4.1), shared by the page that types one in and the
// page that shows one: the parties beside the document cells, the item grid with its Total, and the amount in words.
import { type GstPct, type LineTax, pctToString, type Qty } from "@senstosales/domain";
import { fmtAmountWords, fmtMoney, fmtQty, fmtRate, type RouteOutput } from "@senstosales/schemas";
import type { ReactNode } from "react";

import { type LineColumn, materialTitle, SheetTable } from "../../common/index.ts";

/** The parties on the left; the document cells, two to a row, on the right. */
export function InvoiceTop({ parties, children }: { readonly parties: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-12 divide-x divide-sheet-line">
      <div className="col-span-5 flex flex-col">{parties}</div>
      <div className="col-span-7">{children}</div>
    </div>
  );
}

/** Two document cells on one row: the number, then its date. */
export function CellPair({ children }: { readonly children: ReactNode }) {
  return <div className="grid grid-cols-[6fr_5fr] divide-x divide-sheet-line">{children}</div>;
}

interface Rates {
  readonly cgstPct: GstPct;
  readonly sgstPct: GstPct;
}

/**
 * Widths for 1366 (1086 px for the sheet, D-0627): Taxable and Total fit a GEMC line amount up to ₹99,999.12345, the
 * taxes their 9 % share, Quantity `1,234.567`, HSN eight digits; Description takes the rest.
 */
export function invoiceColumns(rates: Rates | null): readonly LineColumn[] {
  const pct = (rate: GstPct | undefined) => (rate === undefined ? "" : ` ${pctToString(rate)}%`);
  return [
    { label: "Sl. No.", width: "w-12", align: "center" },
    { label: "Description of Goods", align: "left" },
    { label: "HSN/SAC", width: "w-24", align: "center" },
    { label: "Packets", width: "w-20", align: "right" },
    { label: "Quantity", width: "w-24", align: "right" },
    { label: "Rate", width: "w-24", align: "right" },
    { label: "Unit", width: "w-14", align: "center" },
    { label: "Taxable Value", width: "w-28", align: "right" },
    { label: `Central Tax${pct(rates?.cgstPct)}`, width: "w-26", align: "right" },
    { label: `State Tax${pct(rates?.sgstPct)}`, width: "w-26", align: "right" },
    { label: "Total Amount", width: "w-28", align: "right" },
  ];
}

type Line = Pick<
  RouteOutput<"invoice.previewPo">["lines"][number],
  "poItemNo" | "materialCode" | "description" | "drawingNo" | "unit" | "rate"
>;

function TaxCells({ tax, gemc }: { readonly tax: LineTax; readonly gemc: boolean }) {
  return (["taxable", "cgst", "sgst", "total"] as const).map((part) => (
    <SheetTable.Cell key={part} align="right">
      {fmtMoney(tax[part], { gemc })}
    </SheetTable.Cell>
  ));
}

/** One item. Its HSN, packets and quantity cells are the children: typed on the entry page, read on the other. */
export function InvoiceRow({
  line,
  tax,
  gemc,
  children,
}: {
  readonly line: Line;
  readonly tax: LineTax;
  readonly gemc: boolean;
  readonly children: ReactNode;
}) {
  return (
    <tr>
      <SheetTable.Cell align="center">{line.poItemNo}</SheetTable.Cell>
      <SheetTable.Cell title={materialTitle(line.materialCode, line.description, line.drawingNo)} className="truncate">
        {line.description || line.materialCode || "—"}
      </SheetTable.Cell>
      {children}
      <SheetTable.Cell align="right">{fmtRate(line.rate, { gemc })}</SheetTable.Cell>
      <SheetTable.Cell align="center">{line.unit ?? "—"}</SheetTable.Cell>
      <TaxCells tax={tax} gemc={gemc} />
    </tr>
  );
}

/** The printed Total row, under the items. */
export function InvoiceTotalRow({
  qty,
  totals,
  gemc,
}: {
  readonly qty: Qty;
  readonly totals: LineTax;
  readonly gemc: boolean;
}) {
  return (
    <tr className="bg-sheet-head">
      <SheetTable.Cell />
      <SheetTable.Cell>Total</SheetTable.Cell>
      <SheetTable.Cell />
      <SheetTable.Cell />
      <SheetTable.Cell align="right">{fmtQty(qty)}</SheetTable.Cell>
      <SheetTable.Cell />
      <SheetTable.Cell />
      <TaxCells tax={totals} gemc={gemc} />
    </tr>
  );
}

/** The amount in words, in its place whether or not there are items yet (C8). */
export function AmountInWords({ total }: { readonly total: LineTax["total"] }) {
  return <p className="min-h-9 px-3 py-2 role-body-text-sm">{`Total Amount (In Words) :- ${fmtAmountWords(total)}`}</p>;
}
