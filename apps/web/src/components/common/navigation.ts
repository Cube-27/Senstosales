// The sidebar's groups and labels, in plain words (A-29).
import type { LinkProps } from "@tanstack/react-router";

import {
  AlertTriangle,
  AuditLogs,
  Dashboard,
  DeliveryChallan,
  DeliveryTracker,
  type Icon,
  Invoice,
  PurchaseOrder,
  Reports,
  Settings,
  StoreReceipt,
} from "../../lib/icons.ts";

export interface NavItem {
  readonly name: string;
  readonly to: NonNullable<LinkProps["to"]>;
  readonly icon: Icon;
}

export interface NavGroup {
  readonly label: string;
  readonly items: readonly NavItem[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "Work",
    items: [
      { name: "Home", to: "/", icon: Dashboard },
      { name: "Purchase orders", to: "/po", icon: PurchaseOrder },
      { name: "Delivery challans", to: "/dc", icon: DeliveryChallan },
      { name: "Invoices", to: "/invoice", icon: Invoice },
      { name: "Store receipts (SRV)", to: "/srv", icon: StoreReceipt },
    ],
  },
  {
    label: "Reports",
    items: [
      { name: "Delivery tracker", to: "/delivery-tracker", icon: DeliveryTracker },
      { name: "Mismatches", to: "/deviations", icon: AlertTriangle },
      { name: "Daily reports", to: "/reports", icon: Reports },
    ],
  },
  {
    label: "More",
    items: [
      { name: "History", to: "/system/ledger", icon: AuditLogs },
      { name: "Settings", to: "/settings", icon: Settings },
    ],
  },
];

/** An item is active on its own path and below it; the dashboard only on `/`. */
export function isNavItemActive(pathname: string, to: string): boolean {
  if (pathname === to) return true;
  return to !== "/" && pathname.startsWith(`${to}/`);
}
