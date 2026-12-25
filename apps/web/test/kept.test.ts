// @vitest-environment jsdom
import { afterEach, expect, it } from "vite-plus/test";

import { keep, kept } from "../src/lib/kept.ts";

afterEach(() => {
  for (const key of ["a", "ab"]) document.cookie = `${key}=; max-age=0; path=/`;
});

it.each(["dark", '[{"name":"July; bills, 50% paid","n":1}]', "मई की चालान 🙂", "a=b\\c\n"])(
  "gives back %s as it was kept",
  (value) => {
    keep("a", value);
    keep("ab", "other");
    expect(kept("a")).toBe(value);
    expect(kept("ab")).toBe("other");
  },
);

it("has nothing under a key never kept", () => {
  expect(kept("b")).toBeNull();
});
