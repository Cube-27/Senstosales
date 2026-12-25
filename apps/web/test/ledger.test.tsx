// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { type Call, renderApp, signedIn, stubApi } from "./app.tsx";

// jsdom lacks the pointer-capture and scrolling APIs Radix Select calls.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const id = (tag: string): string => `01J${"0".repeat(23 - tag.length)}${tag}`;

const ENTRIES = [
  {
    id: id("A1"),
    at: "2025-05-03T04:00:00.000Z",
    actor: "admin",
    action: "dc.create",
    entityType: "dc",
    entityId: id("D1"),
    before: null,
    after: { number: "12" },
    jobId: null,
  },
  {
    id: id("A2"),
    at: "2025-05-01T18:00:00.000Z",
    actor: "admin",
    action: "flag.acknowledge",
    entityType: "reconciliation_issue",
    entityId: id("F1"),
    before: { status: "open" },
    after: { status: "acknowledged" },
    jobId: null,
  },
];

function ledgerApi() {
  return stubApi({ ...signedIn(true), "GET /api/audit": { items: ENTRIES, total: 2 } });
}

const lists = (calls: Call[]) => calls.filter((c) => c.route === "GET /api/audit");
const bodyRows = () => within(screen.getAllByRole("rowgroup")[1] as HTMLElement).getAllByRole("row");

describe("history (SPEC-17 PR 2)", () => {
  it("lists the audit rows newest first, each a sentence of what was done", async () => {
    const calls = ledgerApi();
    renderApp("/system/ledger");
    expect(await screen.findByRole("heading", { level: 1, name: "History" })).toBeTruthy();
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "When",
      "What happened",
      "About",
      "",
    ]);
    await screen.findByText("You made challan 12");
    expect(
      bodyRows().map((r) =>
        within(r)
          .getAllByRole("cell")
          .map((c) => c.textContent),
      ),
    ).toEqual([
      ["03/05/2025, 09:30:00 IST", "You made challan 12", "Challans", "Details"],
      ["01/05/2025, 23:30:00 IST", "You checked a mismatch", "Mismatches", "Details"],
    ]);
    expect(lists(calls)[0]?.url.searchParams.get("sort")).toBeNull();
  });

  it("has no control that deletes or resets the ledger (INV-83)", async () => {
    ledgerApi();
    renderApp("/system/ledger");
    await screen.findByText("You made challan 12");
    expect(screen.queryByRole("button", { name: /reset|delete|clear|prune/i })).toBeNull();
  });

  it("filters by what it is about and by search text", async () => {
    const calls = ledgerApi();
    renderApp("/system/ledger");
    await screen.findByText("You made challan 12");
    await userEvent.click(screen.getByRole("combobox", { name: "About" }));
    await userEvent.click(await screen.findByRole("option", { name: "Invoices" }));
    await waitFor(() => expect(lists(calls).at(-1)?.url.searchParams.get("entityType")).toBe("invoice"));
    await userEvent.type(screen.getByRole("textbox", { name: "Search history" }), "dc");
    await waitFor(() => expect(lists(calls).at(-1)?.url.searchParams.get("q")).toBe("dc"));
    expect(lists(calls).at(-1)?.url.searchParams.get("entityType")).toBe("invoice");
  });

  it("sorts by time from its header", async () => {
    const calls = ledgerApi();
    renderApp("/system/ledger");
    await screen.findByText("You made challan 12");
    await userEvent.click(screen.getByRole("button", { name: "When" }));
    await waitFor(() => expect(lists(calls).at(-1)?.url.searchParams.get("sort")).toBe("at"));
  });

  it("opens a row's details with the changed values", async () => {
    ledgerApi();
    renderApp("/system/ledger");
    await screen.findByText("You checked a mismatch");
    await userEvent.click(screen.getByText("You checked a mismatch"));
    const dialog = await screen.findByRole("dialog", { name: "You checked a mismatch" });
    expect(within(dialog).getByText("01/05/2025, 23:30:00 IST")).toBeTruthy();
    expect(JSON.parse(within(dialog).getByTestId("payload").textContent ?? "")).toEqual({
      action: "flag.acknowledge",
      actor: "admin",
      entityType: "reconciliation_issue",
      entityId: id("F1"),
      before: { status: "open" },
      after: { status: "acknowledged" },
      jobId: null,
    });
  });

  it("opens the details from the row's Details button, with the saved values by name", async () => {
    ledgerApi();
    renderApp("/system/ledger");
    await screen.findByText("You made challan 12");
    await userEvent.click(within(bodyRows()[0] as HTMLElement).getByRole("button", { name: "Details" }));
    const dialog = await screen.findByRole("dialog", { name: "You made challan 12" });
    expect(
      within(dialog)
        .getAllByRole("row")
        .map((r) => Array.from(r.children, (c) => c.textContent)),
    ).toEqual([
      ["What", "Before", "After"],
      ["Number", "—", "12"],
    ]);
  });
});
