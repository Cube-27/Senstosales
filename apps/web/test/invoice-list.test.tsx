// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { file, renderApp, stubApi } from "./screens.tsx";
import { DC_ID, INVOICE_ID, invoiceRow, PO_ID } from "./doc-fixtures.ts";

const saved = vi.hoisted(() => ({ names: [] as string[] }));
vi.mock("../src/platform/index.ts", () => ({
  getPlatform: async () => ({
    saveFile: async ({ name }: { name: string }) => {
      saved.names.push(name);
      return "saved";
    },
  }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  saved.names = [];
});

const DIRECT_ID = "01J00000000000000000000049";

function api(rows: unknown[], extra: Parameters<typeof stubApi>[0] = {}) {
  return stubApi({
    "GET /api/invoice": () => ({ items: rows, total: rows.length }),
    ...extra,
  });
}

const rowOf = (number: string) => screen.getByRole("link", { name: number }).closest("tr") as HTMLElement;
const cells = (tr: HTMLElement) =>
  within(tr)
    .getAllByRole("cell")
    .map((td) => td.textContent);

describe("/invoice (SPEC-18 PR 3)", () => {
  it("shows seven columns that fit at 1366 wide, an invoice without a challan as No challan", async () => {
    api([invoiceRow(), invoiceRow({ id: DIRECT_ID, number: "INV-18", kind: "direct", dc: null, itemCount: 1 })]);
    renderApp("/invoice");
    await screen.findByRole("link", { name: "INV-18" });
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "Invoice no.",
      "Date",
      "Challan no.",
      "Order no.",
      "Quantity",
      "Value",
      "Excel file",
    ]);
    expect(Number.parseFloat(screen.getByRole("table").style.minWidth)).toBeLessThanOrEqual(1080);
    expect(cells(rowOf("INV-17")).slice(0, 6)).toEqual(["INV-17", "03/05/2025", "17", "4100000101", "6", "₹566.40"]);
    expect(cells(rowOf("INV-18"))[2]).toBe("No challan");
    expect(within(rowOf("INV-17")).getByRole("link", { name: "17" }).getAttribute("href")).toBe(`/dc/${DC_ID}`);
    expect(screen.getAllByRole("link", { name: "4100000101" })[0]?.getAttribute("href")).toBe(`/po/${PO_ID}`);
  });

  it("downloads an invoice's Excel and the register with the list's filters", async () => {
    const calls = api([invoiceRow()], {
      [`GET /api/invoice/${INVOICE_ID}/excel`]: () => file("Invoice_INV-17.xlsx"),
      "GET /api/invoice/export": () => file("Invoice_List_Export_All.csv"),
    });
    renderApp("/invoice?valueMin=100");
    await screen.findByRole("link", { name: "INV-17" });
    fireEvent.click(screen.getByRole("button", { name: "Download invoice INV-17" }));
    await waitFor(() => expect(saved.names).toEqual(["Invoice_INV-17.xlsx"]));
    fireEvent.click(screen.getByRole("button", { name: "Download list" }));
    await waitFor(() => expect(saved.names[1]).toBe("Invoice_List_Export_All.csv"));
    expect(calls.find((c) => c.path === "/api/invoice/export")?.query).toEqual({ dir: "asc", valueMin: "100" });
  });
});
