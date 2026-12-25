// What an upload or a job did, in one plain sentence: "12 files added, 1 could not be read".
import { fmtCount } from "@senstosales/schemas/formatters";

/** `(1, "file")` -> `"1 file"`, `(12, "file")` -> `"12 files"`. */
export const countOf = (n: number, thing: string): string => `${fmtCount(n)} ${thing}${n === 1 ? "" : "s"}`;

/** `added` says what came in; what was left out follows only when there was any. */
export function resultText(added: string, left: { readonly skipped: number; readonly failed: number }): string {
  const parts = [added];
  if (left.skipped > 0) parts.push(`${fmtCount(left.skipped)} already had a newer copy`);
  if (left.failed > 0) parts.push(`${fmtCount(left.failed)} could not be read`);
  return parts.join(", ");
}
