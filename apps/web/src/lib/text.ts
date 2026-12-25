/** A code as legacy titled it on screen: `ord_qty` -> `Ord Qty`, `flag.acknowledge` -> `Flag Acknowledge`. */
export const titleCase = (code: string): string =>
  code.replaceAll(/[._]/g, " ").replaceAll(/\b\w/g, (c) => c.toUpperCase());

/** An object of `keys`, each read by `get`: a form's text fields, without a line for each. */
export const byKey = <K extends string, V>(keys: readonly K[], get: (key: K) => V) =>
  Object.fromEntries(keys.map((key) => [key, get(key)])) as Record<K, V>;

/** A typed text field as stored: trimmed, and `null` when blank. */
export const blankToNull = (s: string): string | null => (s.trim() === "" ? null : s.trim());

const COUNT = /^\d{1,6}$/;

/** Text a count cell (packets) may hold: a whole number, or nothing. */
export const isCountText = (s: string | undefined): boolean => {
  const text = blankToNull(s ?? "");
  return text === null || COUNT.test(text);
};

/** A typed whole count (packets) as stored; blank is `null`. The sheets refuse other text first (`isCountText`). */
export function countOrNull(s: string | undefined): number | null {
  const text = blankToNull(s ?? "");
  return text !== null && COUNT.test(text) ? Number(text) : null;
}
