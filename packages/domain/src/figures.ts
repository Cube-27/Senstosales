// Figures over many rows (INV-122): kept here so an average or a share is rounded one way everywhere.

/** `total` over `count` as a whole stored unit; null over nothing. */
export const meanOf = (total: number, count: number): number | null => (count === 0 ? null : Math.round(total / count));

/** As `meanOf` for a plain count, such as days, which keeps one decimal. */
export const meanCount = (total: number, count: number): number | null =>
  count === 0 ? null : Math.round((total * 10) / count) / 10;

/** What percent `part` is of `whole`, to one decimal; null when there is no whole. */
export const sharePct = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.round((part * 1000) / whole) / 10;
