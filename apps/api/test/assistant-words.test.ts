// The figures in the assistant's words (INV-122), and the numbers offered for one that does not exist.
import { describe, expect, it } from "vite-plus/test";

import { closeNumbers } from "../src/services/assistant/close-numbers.ts";
import { indianAmounts, unknownAmounts } from "../src/services/assistant/words.ts";

describe("amounts in an answer", () => {
  it.each([
    ["₹20,716,752.85 in all", "₹2,07,16,752.85 in all"],
    ["₹ 500 and ₹1500", "₹500 and ₹1,500"],
    ["20,716,752 pieces", "20,716,752 pieces"],
  ])("%s is written %s", (from, to) => expect(indianAmounts(from)).toBe(to));

  it.each([
    ["₹2,07,16,752.85 is left", '["₹2,07,16,752.85"]', []],
    ["₹2,07,16,752 is left", '["₹2,07,16,752.85"]', ["₹2,07,16,752"]],
    ["₹40,000 for 12 orders", '{"rate":"40000.00"}', []],
    ["₹2.07 crore", '["₹2,07,16,752.85"]', ["₹2.07"]],
    ["12 orders", "[]", []],
  ])("%s, given %s", (text, known, unknown) => expect(unknownAmounts(text, known)).toEqual(unknown));
});

describe("close numbers", () => {
  it.each([
    ["a wrong digit, nearest first", "4500019", ["4500077", "4500010", "4500119"], ["4500010", "4500119", "4500077"]],
    ["a missing digit", "450001", ["4500010", "9999999"], ["4500010"]],
    ["part of a number", "4500", ["4500010", "77"], ["4500010"]],
    ["a short number allows one wrong digit", "71", ["72", "85", "7"], ["72", "7"]],
    ["nothing close", "4500019", ["123", ""], []],
  ])("%s", (_, wanted, numbers, close) => expect(closeNumbers(wanted, numbers)).toEqual(close));
});
