// An audit row in plain words: a sentence of who did what, and the values it changed that read as they are.
import type { Qty } from "@senstosales/domain";
import { fmtDate, fmtQty, type RouteOutput, zIsoDate } from "@senstosales/schemas";

import { titleCase } from "../../../lib/text.ts";

export type AuditRow = RouteOutput<"audit.list">["items"][number];
type Snapshot = AuditRow["after"];

/** The one user's name in every audit row (INV-80). */
const USER = "admin";

/** Each action the services write; `{}` is the number or name of what it was done to. */
const DID: Readonly<Record<string, string>> = {
  "po.create": "added order {}",
  "po.update": "changed order {}",
  "po.delete": "deleted order {}",
  "po.ingest": "saved order {} from its BHEL page",
  "po.recompute": "worked out an order's totals again",
  "po_item.manual_dispatched": "typed in the sent quantity of an order item",
  "dc.create": "made challan {}",
  "dc.update": "changed challan {}",
  "dc.delete": "deleted challan {}",
  "invoice.create": "made invoice {}",
  "invoice.update": "changed invoice {}",
  "invoice.delete": "deleted invoice {}",
  "srv.ingest": "saved store receipt {} from its BHEL page",
  "srv.delete": "deleted store receipt {}",
  "flag.acknowledge": "checked a mismatch",
  "source_document.store": "kept a copy of BHEL page {}",
  "buyer.create": "added buyer {}",
  "buyer.update": "changed buyer {}",
  "buyer.delete": "deleted buyer {}",
  "supplier.create": "saved your company details",
  "supplier.update": "changed your company details",
  "settings.update": "changed the settings",
  "secret.set": "saved the BHEL login",
  "secret.clear": "removed the BHEL login",
  "app_user.login": "logged in",
  "app_user.logout": "logged out",
  "app_user.change_password": "changed the password",
  "app_user.reset_defaults": "set the password back to the first one",
};

/** Where a snapshot holds its document's number or name. An SRV's holds its order's number too, so it comes first. */
const NAME_KEYS = ["srvNumber", "number", "poNumber", "name", "unitName", "key"] as const;

function nameOf({ before, after }: Pick<AuditRow, "before" | "after">): string {
  for (const key of NAME_KEYS) {
    const value = after?.[key] ?? before?.[key];
    if (typeof value === "string" && value !== "") return value;
  }
  return "";
}

export const whoDid = (entry: Pick<AuditRow, "actor">): string => (entry.actor === USER ? "You" : entry.actor);

/** `You made challan 12`; an action the table does not name shows as its code in words. */
export function sentenceOf(entry: AuditRow): string {
  const did = DID[entry.action];
  if (did === undefined) return titleCase(entry.action);
  return `${whoDid(entry)} ${did.replace("{}", () => nameOf(entry))}`.trim();
}

/**
 * The stored values shown by name. Amounts and other quantities are stored as scaled integers (C3), and lines as
 * lists, so they stay in the technical details.
 */
const FIELDS: Readonly<Record<string, string>> = {
  srvNumber: "Receipt number",
  number: "Number",
  poNumber: "Order number",
  name: "Name",
  unitName: "Buyer name",
  state: "State",
  stateCode: "State code",
  poDate: "Order date",
  dcDate: "Challan date",
  invoiceDate: "Invoice date",
  srvDate: "Receipt date",
  financialYear: "Financial year",
  manualDispatchedQty: "Quantity typed as sent",
  manualNote: "Note",
  note: "Note",
  gemcNumber: "GEMC No.",
  gcNumber: "GC No.",
  gcDate: "GC date",
  enquiry: "Enquiry",
  quotation: "Quotation",
  orderType: "Order type",
  ourRef: "Our reference",
  departmentNo: "Department",
  consigneeName: "Consignee",
  consigneeAddress: "Consignee address",
  consigneeGstin: "Consignee GSTIN",
  inspectionCompany: "Inspection company",
  ewayBillNo: "E-way bill No.",
  vehicleNo: "Vehicle No.",
  lrNo: "LR No.",
  transporter: "Transporter",
  modeOfTransport: "Mode of transport",
  address: "Address",
  gstin: "GSTIN",
  contact: "Contact",
  remarks: "Remarks",
};

function shown(key: string, snapshot: Snapshot): string {
  const value = snapshot?.[key];
  // The one quantity shown, stored in milli-units.
  if (key === "manualDispatchedQty" && Number.isSafeInteger(value)) return fmtQty(value as Qty);
  if (typeof value !== "string" || value === "") return "—";
  const date = zIsoDate.safeParse(value);
  return date.success ? fmtDate(date.data) : value;
}

export interface Change {
  readonly key: string;
  readonly label: string;
  readonly before: string;
  readonly after: string;
}

/** The named values the action set, changed or removed. */
export const changesOf = ({ before, after }: Pick<AuditRow, "before" | "after">): readonly Change[] =>
  Object.entries(FIELDS)
    .map(([key, label]) => ({ key, label, before: shown(key, before), after: shown(key, after) }))
    .filter((change) => change.before !== change.after);
