import type { RouteOutput } from "@senstosales/schemas";
import { fmtDate, fmtMoney } from "@senstosales/schemas";

import { InfoField } from "../../common/index.ts";
import { type RawField, rawValue } from "./header-fields.ts";

type Po = RouteOutput<"po.detail">["po"];

/** Every header field of the order: its label, its value (empty when the order has none) and whether it is long. */
function fields(po: Po): readonly (readonly [label: string, value: string | null, wide?: boolean])[] {
  const raw = (field: RawField) => rawValue(po.rawHeader, field);
  const money = (m: Po["poValue"]) => (m === null ? "" : fmtMoney(m, { gemc: po.isGemc }));
  return [
    ["Order no.", po.poNumber],
    ["Order date", po.poDate && fmtDate(po.poDate)],
    ["Order type", po.orderType],
    ["Amendment no.", String(po.amendNo)],
    ["Order value", money(po.poValue)],
    ["Net value", money(po.netPoValue)],
    ["FOB value", raw("fobValue")],
    ["Currency", raw("currency")],
    ["Exchange rate", raw("exRate")],
    ["GEMC no.", po.gemcNumber],
    ["GEMC date", raw("gemcDate")],
    ["Enquiry no.", po.enquiry],
    ["Enquiry date", raw("enquiryDate")],
    ["Quotation no.", po.quotation],
    ["Quotation date", raw("quotationDate")],
    ["RC no.", raw("rcNo")],
    ["Our ref", raw("ourRef")],
    ["Department no.", raw("department")],
    ["Supplier", raw("supplierName"), true],
    ["Supplier code", raw("supplierCode")],
    ["GSTIN", raw("supplierGstin")],
    ["Phone", raw("phone")],
    ["Email", raw("email"), true],
    ["TIN no.", raw("tinNo")],
    ["ECC no.", raw("eccNo")],
    ["MPCT no.", raw("mpctNo")],
    ["Inspection by", raw("inspectionBy")],
    ["Inspection at", raw("inspectionAt")],
    ["Consignee", raw("consignee"), true],
    ["Issued by", raw("issuerName")],
    ["Designation", raw("designation")],
  ];
}

/** The order's header on one panel: only the fields it has, so nothing empty is on screen. */
export function PODetailInfo({ po }: { readonly po: Po }) {
  return (
    <section aria-label="Order details" className="flex flex-col gap-2">
      <h2 className="role-section-title">Order details</h2>
      <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4">
        <div className="grid grid-cols-3 gap-x-6 gap-y-4 lg:grid-cols-4">
          {fields(po).map(
            ([label, value, wide]) =>
              value && <InfoField key={label} label={label} value={<span title={value}>{value}</span>} wide={wide} />,
          )}
        </div>
        {po.remarks && (
          <div>
            <div className="mb-1 role-field-label">Remarks</div>
            <p className="whitespace-pre-line role-field-value">{po.remarks}</p>
          </div>
        )}
      </div>
    </section>
  );
}
