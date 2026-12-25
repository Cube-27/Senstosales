// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { renderApp, stubApi } from "./screens.tsx";

vi.mock("../src/platform/index.ts", () => ({
  getPlatform: async () => ({ pickFiles: async () => null, pickFolder: async () => null }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SRV_A = "01J00000000000000000000031";
const SRV_B = "01J00000000000000000000032";
const PO_ID = "01J00000000000000000000010";

/** An SRV list row on the wire: quantities and money are decimal strings. */
const srv = (over: Record<string, unknown> = {}) => ({
  id: SRV_A,
  srvNumber: "5000000101",
  srvDate: "2025-03-02",
  poNumber: "4100000101",
  poId: PO_ID,
  ordQty: "10",
  rcdQty: "6",
  acceptedQty: "5",
  rejQty: "1",
  value: "600",
  ...over,
});

const byPo = (over: Record<string, unknown> = {}) => ({
  poNumber: "4100000101",
  poId: PO_ID,
  latestSrvDate: "2025-03-02",
  srvCount: 2,
  ordQty: "10",
  rcdQty: "8",
  acceptedQty: "7",
  rejQty: "1",
  value: "800",
  ...over,
});

function api() {
  return stubApi({
    "GET /api/srv": (call) =>
      call.query["poNumber"]
        ? { items: [srv(), srv({ id: SRV_B, srvNumber: "5000000102", rcdQty: "2" })], total: 2 }
        : { items: [srv(), srv({ id: SRV_B, srvNumber: "5000000102", poId: null, poNumber: "4100000999" })], total: 2 },
    "GET /api/srv/by-po": () => ({ items: [byPo()], total: 1 }),
  });
}

const bodyRows = () =>
  screen.getAllByRole("row").filter((tr) => tr.closest("tbody") && !tr.hasAttribute("aria-hidden"));

const headers = () => screen.getAllByRole("columnheader").map((th) => th.textContent);
const tableWidth = () => Number.parseFloat(screen.getByRole("table").style.minWidth);

describe("/srv (SPEC-16 PR 4)", () => {
  it("lists SRVs with their totals and labels an SRV whose PO is not in the system (INV-40)", async () => {
    api();
    renderApp("/srv");
    await screen.findByText("5000000102");
    const [first, second] = bodyRows() as [HTMLElement, HTMLElement];
    expect(within(first).getByRole("link", { name: "4100000101" }).getAttribute("href")).toBe(`/po/${PO_ID}`);
    expect(within(second).getByText("Order not found")).toBeTruthy();
    expect(within(second).queryByRole("link", { name: "4100000999" })).toBeNull();
    expect(within(first).getByText("₹600.00")).toBeTruthy();
    expect(headers()).toEqual(["Receipt no.", "Date", "Order no.", "Received", "Accepted", "Rejected", "Value"]);
    expect(tableWidth()).toBeLessThanOrEqual(1080);
    // Accepted is the SRV's own accepted quantity (INV-09).
    expect(
      within(first)
        .getAllByRole("cell")
        .slice(3, 6)
        .map((td) => td.textContent),
    ).toEqual(["6", "5", "1"]);
  });

  it("switches to the by-PO view, whose SRV count opens that PO's SRVs", async () => {
    const calls = api();
    const { router } = renderApp("/srv");
    await screen.findByText("5000000102");
    fireEvent.click(screen.getByRole("button", { name: "By order" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ view: "po" }));
    const show = await screen.findByRole("button", { name: "Show receipts for order 4100000101" });
    expect(show.textContent).toBe("Show 2");
    expect(headers()).toEqual([
      "Order no.",
      "Last receipt",
      "Ordered",
      "Received",
      "Accepted",
      "Rejected",
      "Value",
      "Receipts",
    ]);
    expect(tableWidth()).toBeLessThanOrEqual(1080);
    fireEvent.click(show);
    await screen.findByRole("link", { name: "5000000102" });
    expect(calls.find((c) => c.path === "/api/srv" && c.query["poNumber"])?.query["poNumber"]).toBe("4100000101");
  });
});
