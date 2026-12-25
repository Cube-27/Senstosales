import { describe, expect, it } from "vite-plus/test";

import { meanOf, meanTenths, shareTenths } from "../src/index.ts";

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
    [11, 3, 37],
    [8, 2, 40],
    [0, 0, null],
  ])("the mean of %i over %i is %s tenths", (total, count, mean) => {
    expect(meanTenths(total, count)).toBe(mean);
  });

  it.each([
    [1_500, 7_000, 214],
    [3, 2, 1_500],
    [0, 5, 0],
    [5, 0, null],
  ])("%i of %i is %s tenths of a percent", (part, whole, percent) => {
    expect(shareTenths(part, whole)).toBe(percent);
  });
});
