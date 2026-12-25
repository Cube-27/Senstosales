// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { file, renderApp, stubApi } from "./screens.tsx";
import { DC_ID, dcRow, FY_REF } from "./doc-fixtures.ts";

const saved = vi.hoisted(() => ({ files: [] as { name: string; text: string }[] }));
vi.mock("../src/platform/index.ts", () => ({
  getPlatform: async () => ({
    saveFile: async ({ name, data }: { name: string; data: Blob }) => {
      saved.files.push({ name, text: await data.text() });
      return "saved";
    },
  }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  saved.files = [];
});

function api(rows: unknown[], extra: Parameters<typeof stubApi>[0] = {}) {
  return stubApi({
    "GET /api/dc": () => ({ items: rows, total: rows.length }),
    ...extra,
  });
}

const cells = (tr: HTMLElement) =>
  within(tr)
    .getAllByRole("cell")
    .map((td) => td.textContent);
const rowOf = (number: string) => screen.getByRole("link", { name: number }).closest("tr") as HTMLElement;

describe("/dc (SPEC-18 PR 1)", () => {
  it("shows eight columns that fit at 1366 wide, a flagged challan tagged (INV-60)", async () => {
    api([dcRow({ openFlagCount: 2 })]);
    renderApp("/dc");
    await screen.findByRole("link", { name: "17" });
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "Challan no.",
      "Date",
      "Order no.",
      "Sent",
      "Received",
      "Value",
      "Status",
      "Next step",
    ]);
    expect(Number.parseFloat(screen.getByRole("table").style.minWidth)).toBeLessThanOrEqual(1080);
    expect(cells(rowOf("17")).slice(0, 6)).toEqual(["17", "02/05/2025", "4100000101", "6.5", "3", "₹500.00"]);
    expect(within(rowOf("17")).getByText("Mismatch").getAttribute("title")).toBe("2 to check");
    expect(screen.getByRole("link", { name: "4100000101" }).getAttribute("href")).toBe(
      "/po/01J00000000000000000000010",
    );
  });

  it("offers Make invoice until the challan is invoiced (INV-28)", async () => {
    api([dcRow(), dcRow({ id: "01J00000000000000000000039", number: "18", invoice: FY_REF })]);
    renderApp("/dc");
    await screen.findByRole("link", { name: "18" });
    const open = within(rowOf("17"));
    expect(open.getByText("To invoice")).toBeTruthy();
    const make = open.getByRole("link", { name: "Make invoice for challan 17" });
    expect([make.textContent, make.getAttribute("href")]).toEqual(["Make invoice", `/invoice/create?dc=${DC_ID}`]);
    const invoiced = within(rowOf("18"));
    expect(invoiced.getByText("Invoiced")).toBeTruthy();
    expect(invoiced.queryByRole("link", { name: /^Make invoice/ })).toBeNull();
  });

  it("downloads the list CSV with the list's filters", async () => {
    const calls = api([dcRow()], {
      "GET /api/dc/export": () => file("DC_List_Export_All.csv", "csv"),
    });
    renderApp("/dc?q=4100&from=2025-04-01");
    await screen.findByRole("link", { name: "17" });
    fireEvent.click(screen.getByRole("button", { name: "Download list" }));
    await waitFor(() => expect(saved.files).toEqual([{ name: "DC_List_Export_All.csv", text: "csv" }]));
    expect(calls.find((c) => c.path === "/api/dc/export")?.query).toEqual({
      dir: "asc",
      q: "4100",
      from: "2025-04-01",
    });
    expect(await screen.findByText("Challan list downloaded")).toBeTruthy();
  });
});
