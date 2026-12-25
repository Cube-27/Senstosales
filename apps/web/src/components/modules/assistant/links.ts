// Where the assistant's answers lead: the page of each record and screen, and the route of each file it offers.
import type { Download } from "@senstosales/schemas";
import { linkOptions } from "@tanstack/react-router";

import { api } from "../../../lib/api.ts";
import type { Answer, OfferedFile } from "./useConversation.ts";

type Opens = NonNullable<Answer["open"]>;
export type RecordRef = Extract<Opens, { kind: string }>;
type Screen = Extract<Opens, { screen: string }>["screen"];

/** The page of one record. */
export function recordLink({ kind, id }: RecordRef) {
  const params = { id };
  switch (kind) {
    case "order":
      return linkOptions({ to: "/po/$id", params });
    case "receipt":
      return linkOptions({ to: "/srv/$id", params });
    case "challan":
      return linkOptions({ to: "/dc/$id", params });
    case "invoice":
      return linkOptions({ to: "/invoice/$id", params });
  }
}

const SCREENS = {
  home: "/",
  orders: "/po",
  receipts: "/srv",
  challans: "/dc",
  invoices: "/invoice",
  reports: "/reports",
  deliveries: "/delivery-tracker",
  mismatches: "/deviations",
  history: "/system/ledger",
  new_challan: "/dc/create",
  new_invoice: "/invoice/create",
  bhel_sync: "/po/ingest-bhel",
  settings: "/settings",
} as const satisfies Record<Screen, string>;

export const openAnswer = (opens: Opens) =>
  "screen" in opens ? linkOptions({ to: SCREENS[opens.screen] }) : recordLink(opens);

/** Fetches an offered file through its own route, so a challan or a register is the same file its screen gives. */
export function requestFile(offer: OfferedFile): Promise<Download> {
  switch (offer.file) {
    case "result":
      return api.request("assistant.resultExcel", { params: { id: offer.id } });
    case "challan":
      return api.request("dc.excel", { params: { id: offer.id } });
    case "certificate":
      return api.request("dc.gcExcel", { params: { id: offer.id } });
    case "invoice":
      return api.request("invoice.excel", { params: { id: offer.id } });
  }
  const query = { from: offer.from, to: offer.to };
  switch (offer.file) {
    case "order_register":
      return api.request("reports.poRegisterExport", { query });
    case "challan_register":
      return api.request("reports.dcRegisterExport", { query });
    case "invoice_register":
      return api.request("reports.invoiceRegisterExport", { query });
    case "pending_report":
      return api.request("reports.pendingExport", { query });
    case "reconciliation_report":
      return api.request("reports.reconciliationExport", { query });
    case "dispatch_report":
      return api.request("reports.dispatchExport", { query });
    case "delivery_report":
      return api.request("deliveryTracker.export", { query: { dueFrom: offer.from, dueTo: offer.to } });
  }
}
