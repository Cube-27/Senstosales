// Figures over many rows (INV-122): kept here so an average or a share is rounded one way everywhere.

/** `total` over `count` as a whole stored unit; null over nothing. */
export const meanOf = (total: number, count: number): number | null => (count === 0 ? null : Math.round(total / count));

/** As `meanOf` for a plain count, such as days, in whole tenths (C3). */
export const meanTenths = (total: number, count: number): number | null => meanOf(total * 10, count);

/** What `part` is of `whole` in whole tenths of a percent; null when there is no whole. */
export const shareTenths = (part: number, whole: number): number | null => meanOf(part * 1000, whole);
