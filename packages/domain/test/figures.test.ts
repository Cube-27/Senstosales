import { describe, expect, it } from "vite-plus/test";

import { meanCount, meanOf, sharePct } from "../src/index.ts";

describe("figures over many rows (INV-122)", () => {
  it.each([
    [10_000, 4, 2_500],
    [10_000, 3, 3_333],
    [20_000, 3, 6_667],
    [0, 3, 0],
    [0, 0, null],
  ])("the mean of %i over %i is %s", (total, count, mean) => {
    expect(meanOf(total, count)).toBe(mean);
  });

  it.each([
    [11, 3, 3.7],
    [8, 2, 4],
    [0, 0, null],
  ])("the mean count of %i over %i is %s", (total, count, mean) => {
    expect(meanCount(total, count)).toBe(mean);
  });

  it.each([
    [1_500, 7_000, 21.4],
    [3, 2, 150],
    [0, 5, 0],
    [5, 0, null],
  ])("%i of %i is %s percent", (part, whole, percent) => {
    expect(sharePct(part, whole)).toBe(percent);
  });
});
