// What this PC remembers between starts: the theme and the searches. Kept in cookies, since the app's address has a new
// port at each start and `localStorage` belongs to one port. Nothing secret goes here.
const YEAR_S = 365 * 24 * 60 * 60;

/** Only what a cookie cannot hold is escaped: one has about 4,000 characters, and escaping everything doubles the text. */
const escaped = (value: string): string => value.replaceAll(/[^!#-$&-+\--:<-~]/gu, encodeURIComponent);

/** What was kept under `key`, or null. */
export function kept(key: string): string | null {
  const start = `${key}=`;
  const cookie = document.cookie.split("; ").find((one) => one.startsWith(start));
  if (cookie === undefined) return null;
  try {
    return decodeURIComponent(cookie.slice(start.length));
  } catch {
    return null;
  }
}

/** Keeps `value` for a year. One that is too long is not kept: it lasts until the app closes. */
export function keep(key: string, value: string): void {
  document.cookie = `${key}=${escaped(value)}; max-age=${YEAR_S}; path=/; samesite=strict`;
}
