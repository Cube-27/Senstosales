// What a printed challan says beside its items: the invoice it cites and its numbered remarks (INV-116). The workbook,
// the screens, the dispatch report and the assistant all read it here, so they cannot differ (D-0676).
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

/** Remarks 1 and 2 are the invoice and the guarantee certificate; the user's notes have 4 to 6. */
const DIMENSION_REPORT = 3;
const FIRST_NOTE = 4;
const LAST_NOTE = 6;

/** The remark note `i` (from 0) prints in: the notes past the last one join it. */
export const noteRemark = (i: number): number => Math.min(FIRST_NOTE + i, LAST_NOTE);

/** The notes as a DC stores them, a blank line between two; `null` when all are blank. */
export function joinNotes(notes: readonly string[]): string | null {
  const typed = notes.map((note) => note.trim()).filter((note) => note !== "");
  return typed.length === 0 ? null : typed.join("\n\n");
}

const splitNotes = (remarks: string | null): string[] =>
  (remarks ?? "")
    .split(/\n[^\S\n]*\n/)
    .map((note) => note.trim())
    .filter((note) => note !== "");

/** The remarks after the first two: the Dimension Report when there is an Our Ref, then the notes. */
export function challanRemarks(dc: { readonly ourRef: string | null; readonly remarks: string | null }) {
  const printed = new Map<number, string>();
  const ourRef = (dc.ourRef ?? "").trim();
  if (ourRef !== "") printed.set(DIMENSION_REPORT, `Dimension Report ${ourRef}`);
  for (const [i, note] of splitNotes(dc.remarks).entries()) {
    const no = noteRemark(i);
    const before = printed.get(no);
    printed.set(no, before === undefined ? note : `${before}  ${note}`);
  }
  return [...printed].map(([no, text]) => ({ no, text }));
}
