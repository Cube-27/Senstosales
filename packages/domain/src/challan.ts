// The invoice a challan cites. The workbook, the challan page, the dispatch report and the assistant all read it here,
// so they cannot differ.
import type { IsoDate } from "./dates.ts";

interface InvoiceRef {
  readonly number: string | null;
  readonly date?: IsoDate | null;
}

/** The invoice a DC cites: the one typed on it (EC-47), else the one made from it (D-0586). */
export function citedInvoice(typed: InvoiceRef, made: InvoiceRef | null): Required<InvoiceRef> {
  const own = typed.number === null ? made : null;
  return { number: typed.number ?? own?.number ?? null, date: typed.date ?? own?.date ?? null };
}
