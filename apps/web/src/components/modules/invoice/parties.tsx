import type { RouteOutput } from "@senstosales/schemas";
import { Link } from "@tanstack/react-router";

import { SheetValue } from "../../common/index.ts";

type Preview = RouteOutput<"invoice.previewPo">;
type Supplier = Pick<Preview["header"], "supplierName" | "supplierAddress" | "supplierGstin" | "supplierContact">;

/** The supplier as the invoice prints it: the name and address, the GSTIN, the contact. Four rows of the sheet. */
export function SupplierBlock({ supplier }: { readonly supplier: Supplier | null }) {
  return (
    <div
      role="group"
      aria-label="Supplier"
      className="flex min-h-36 flex-1 flex-col gap-0.5 border-b border-sheet-line px-3 py-2"
    >
      <span className="role-field-value">{supplier?.supplierName || "—"}</span>
      <span className="flex-1 whitespace-pre-wrap role-body-text-sm">{supplier?.supplierAddress}</span>
      <span className="role-body-text-sm">{`GSTIN/UIN: ${supplier?.supplierGstin ?? "—"}`}</span>
      <span className="role-body-text-sm">{`Contact: ${supplier?.supplierContact ?? "—"}`}</span>
    </div>
  );
}

/** The buyer's cells on a saved invoice. */
export function BuyerValues({ invoice }: { readonly invoice: RouteOutput<"invoice.detail">["invoice"] }) {
  return (
    <>
      <SheetValue label="Buyer" value={invoice.buyerName} />
      <SheetValue label="Buyer Address" value={invoice.buyerAddress} />
      <SheetValue label="GSTIN/UIN" value={invoice.buyerGstin} />
      <SheetValue label="State Name" value={invoice.buyerState} />
      <SheetValue label="Place of Supply" value={invoice.placeOfSupply} />
    </>
  );
}

/** The challan an invoice is made from; an invoice made from the order has none. */
export function ChallanLink({ dc }: Readonly<Pick<Preview, "dc">>) {
  if (dc === null) return "No challan";
  return (
    <Link to="/dc/$id" params={{ id: dc.id }} className="role-reference-link">
      {dc.number}
    </Link>
  );
}

export function OrderLink({ po }: Readonly<Pick<Preview, "po">>) {
  return (
    <Link to="/po/$id" params={{ id: po.id }} className="role-reference-link">
      {po.poNumber}
    </Link>
  );
}
