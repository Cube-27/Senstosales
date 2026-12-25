// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { renderApp, stubApi } from "./screens.tsx";

const picked = vi.hoisted(() => ({ files: null as File[] | null }));
vi.mock("../src/platform/index.ts", () => ({
  getPlatform: async () => ({ pickFiles: async () => picked.files, pickFolder: async () => picked.files }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ID_A = "01J00000000000000000000001";
const ID_B = "01J00000000000000000000002";

/** A PO list row on the wire: quantities and money are decimal strings. */
const row = (over: Record<string, unknown> = {}) => ({
  id: ID_A,
  poNumber: "4100000101",
  poDate: "2025-01-05",
  isGemc: false,
  poValue: "1234.56789",
  status: "Pending",
  ordQty: "10",
  dspQty: "4",
  rcdQty: "7",
  rejQty: "1",
  balanceQty: "3",
  itemCount: 2,
  uninvoicedQty: "10",
  dcCount: 0,
  invoiceCount: 0,
  srvCount: 1,
  openFlagCount: 0,
  ...over,
});

function api(rows: unknown[], extra: Parameters<typeof stubApi>[0] = {}) {
  return stubApi({
    "GET /api/po": () => ({ items: rows, total: rows.length }),
    ...extra,
  });
}

const cells = (tr: HTMLElement) =>
  within(tr)
    .getAllByRole("cell")
    .map((td) => td.textContent);
const bodyRows = () =>
  screen.getAllByRole("row").filter((tr) => tr.closest("tbody") && !tr.hasAttribute("aria-hidden"));

describe("/po (SPEC-16 PR 1)", () => {
  it("shows what is ordered, sent and left in eight columns, a flagged order tagged (INV-60, INV-65)", async () => {
    api([row({ isGemc: true, openFlagCount: 2, status: "Delivered" })]);
    renderApp("/po");
    await screen.findByRole("link", { name: "4100000101" });
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "Order no.",
      "Date",
      "Ordered",
      "Sent",
      "Left to send",
      "Received",
      "Status",
      "Next step",
    ]);
    const tr = bodyRows()[0]!;
    expect(cells(tr).slice(0, 6)).toEqual(["4100000101", "05/01/2025", "10", "4", "3", "7"]);
    expect(within(tr).getByText("Delivered")).toBeTruthy();
    expect(within(tr).getByText("Mismatch").getAttribute("title")).toBe("2 to check");
    expect(tr.dataset["highlighted"]).toBe("true");
  });

  it("fits its columns in the 1080px a list has at 1366 wide", async () => {
    api([row()]);
    renderApp("/po");
    await screen.findByRole("link", { name: "4100000101" });
    expect(Number.parseFloat(screen.getByRole("table").style.minWidth)).toBeLessThanOrEqual(1080);
  });

  it("offers Make challan on an order with something left, and nothing on one that is all sent", async () => {
    api([row(), row({ id: ID_B, poNumber: "4100000102", balanceQty: "0" })]);
    renderApp("/po");
    const link = await screen.findByRole("link", { name: "Make challan for order 4100000101" });
    expect([link.textContent, link.getAttribute("href")]).toEqual(["Make challan", `/dc/create?po=${ID_A}`]);
    expect(screen.getByRole("link", { name: "4100000102" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Make challan for order 4100000102" })).toBeNull();
  });

  it("says why the list is empty: no orders at all, or none that match", async () => {
    api([]);
    renderApp("/po");
    expect(await screen.findByText(/^No orders yet\./)).toBeTruthy();
    cleanup();
    renderApp("/po?q=999");
    expect(await screen.findByText(/^No order matches\./)).toBeTruthy();
  });

  it("filters GEMC orders", async () => {
    const calls = api([row()]);
    renderApp("/po");
    fireEvent.click(await screen.findByRole("button", { name: "GEMC only" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.path === "/api/po").at(-1)?.query).toMatchObject({ gemc: "true" }),
    );
  });

  it("filters by status, and a second click on the status shows all again", async () => {
    const calls = api([row()]);
    const { router } = renderApp("/po");
    await screen.findByRole("link", { name: "4100000101" });
    fireEvent.click(screen.getByRole("button", { name: "Delivered" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ status: "Delivered" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.path === "/api/po").at(-1)?.query).toMatchObject({ status: "Delivered" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delivered" }));
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty("status"));
  });

  it("uploads picked PO pages and lists each file's outcome", async () => {
    picked.files = [new File(["<p>a</p>"], "a.html"), new File(["<p>b</p>"], "b.html")];
    const calls = api([row()], {
      "POST /api/po/upload": (call) => {
        const name = (call.body as { files: { name: string }[] }).files[0]!.name;
        return {
          results: [
            name === "a.html"
              ? { name, status: "accepted", reason: null }
              : { name, status: "skipped", reason: "A newer copy of this PO is already stored." },
          ],
        };
      },
    });
    renderApp("/po");
    fireEvent.click(await screen.findByRole("button", { name: "Add files" }));
    fireEvent.click(await screen.findByRole("button", { name: "Choose order files" }));
    expect(await screen.findByText("A newer copy of this PO is already stored.")).toBeTruthy();
    await waitFor(() => expect(calls.filter((c) => c.path === "/api/po/upload")).toHaveLength(2));
  });
});
