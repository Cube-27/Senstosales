// Document numbers close to one that does not exist, since a spoken number is often misheard by a digit or two.

/** How many digits must be changed, added or dropped to turn `a` into `b`. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, at) => at);
  for (const [i, from] of [...a].entries()) {
    const next = [i + 1];
    for (const [j, to] of [...b].entries()) {
      next.push(Math.min(row[j + 1]! + 1, next[j]! + 1, row[j]! + Number(from !== to)));
    }
    row = next;
  }
  return row[b.length]!;
}

/** Two wrong digits in a short number would match nearly every other. */
const LONG_NUMBER = 5;
const MOST = 5;

/** The numbers closest to `wanted`, best first: a digit or two apart, else those that hold it or are held in it. */
export function closeNumbers(wanted: string, numbers: Iterable<string>): string[] {
  const all = [...new Set(numbers)].filter((number) => number !== "");
  const apart = wanted.length >= LONG_NUMBER ? 2 : 1;
  const near = all
    .map((number) => ({ number, far: distance(wanted, number) }))
    .filter(({ far }) => far <= apart)
    .sort((a, b) => a.far - b.far)
    .map(({ number }) => number);
  const parts = all.filter((number) => number.includes(wanted) || wanted.includes(number));
  return [...new Set([...near, ...parts])].slice(0, MOST);
}
