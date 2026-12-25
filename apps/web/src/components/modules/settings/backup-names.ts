// When a backup was made, read from its file name: `daily-2026-10-14.db` holds an Indian date, the others an instant in
// UTC (`manual-20261015T040000Z.db`).
import { fmtDate, fmtInstantDateTime, zIsoDate } from "@senstosales/schemas";

const STAMP = /(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.db$/;
const DAY = /(\d{4}-\d{2}-\d{2})\.db$/;

/** `daily-2026-10-14.db` -> `"14/10/2026"`, `safety-20261015T040000Z.db` -> `"15/10/2026, 09:30:00 IST"`. */
export function madeOn(name: string): string {
  const stamp = STAMP.exec(name);
  if (stamp !== null) {
    const [, year, month, day, hour, minute, second] = stamp;
    return fmtInstantDateTime(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
  }
  const date = zIsoDate.safeDecode(DAY.exec(name)?.[1] ?? "");
  return fmtDate(date.success ? date.data : null);
}
