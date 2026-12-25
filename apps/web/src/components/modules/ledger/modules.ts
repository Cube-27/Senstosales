// The History screen's "About" column and filter: each audited entity type by its plain name.

/** Every entity type an audit row is written for (`apps/api` services), in the filter's order. */
export const MODULES: Readonly<Record<string, string>> = {
  po: "Orders",
  po_item: "Order items",
  dc: "Challans",
  invoice: "Invoices",
  srv: "Store receipts",
  reconciliation_issue: "Mismatches",
  source_document: "BHEL pages",
  buyer: "Buyers",
  supplier: "Your company",
  settings: "Settings",
  secret: "BHEL login",
  app_user: "Your login",
};

/** An entity type's name; a type the table does not name shows as itself. */
export const moduleOf = (entityType: string): string => MODULES[entityType] ?? entityType;
