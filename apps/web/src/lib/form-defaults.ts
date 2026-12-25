/** Two form values are the same when they hold the same data; they are plain text, numbers, lists and nulls. */
export const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether any of a form's values differs from what the form started with. */
export const isChanged = <T extends object>(values: T, start: T): boolean =>
  (Object.keys(start) as (keyof T)[]).some((key) => !sameValue(values[key], start[key]));

/**
 * A form's values once its defaults change from `before` to `after`: what the user typed stays, and every field still
 * at its old default takes the new one.
 */
export function mergeDefaults<T extends object>(typed: T, before: T, after: T): T {
  const merged = { ...after };
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (!sameValue(typed[key], before[key])) merged[key] = typed[key];
  }
  return merged;
}
