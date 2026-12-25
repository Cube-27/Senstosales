// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { renderApp, reply, signedIn, stubApi } from "./app.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SUMMARY = {
  poValue: "1500000",
  invoicedValue: "84000.5",
  avgLeadTimeDays: 12,
  overdueCount: 3,
  overduePoCount: 2,
  uninvoicedDcCount: 1,
  openFlagCount: 2,
  pendingDispatchValue: "250000",
  funnel: { ordQty: "1000", dspQty: "400", invoicedQty: "250", rcdQty: "333.4", pendingQty: "550" },
};

const ACTIVITY = [
  {
    type: "po",
    id: "01J00000000000000000000PA1",
    number: "4500001",
    date: "2025-01-05",
    createdAt: "2025-01-05T10:00:00Z",
  },
  { type: "dc", id: "01J00000000000000000000DC1", number: "12", date: null, createdAt: "2025-01-04T10:00:00Z" },
  {
    type: "invoice",
    id: "01J00000000000000000000NV1",
    number: "7",
    date: "2025-01-03",
    createdAt: "2025-01-03T10:00:00Z",
  },
];

function dashboardApi(summary = (_url: URL): unknown => SUMMARY) {
  return stubApi({
    ...signedIn(true),
    "GET /api/dashboard/summary": (_body: unknown, url: URL) => summary(url),
    "GET /api/dashboard/activity": ACTIVITY,
  });
}

/** Each stat card's label and value, in order. */
const cards = (): Array<[string, string]> =>
  Array.from(screen.getByRole("region", { name: "Page summary" }).children, (card) => {
    const [label, value] = Array.from(card.querySelectorAll("p"), (p) => p.textContent ?? "");
    return [label ?? "", value ?? ""];
  });

const work = () => screen.getByRole("region", { name: "Work waiting for you" });
const jobs = () =>
  within(work())
    .getAllByRole("listitem")
    .map((row) => [
      ...Array.from(row.querySelectorAll("p"), (p) => p.textContent),
      within(row).getByRole("link").textContent,
      within(row).getByRole("link").getAttribute("href"),
    ]);

describe("home (SPEC-15 PR 4)", () => {
  it("leads with the waiting work: its count, why it matters and its button (INV-60)", async () => {
    dashboardApi();
    renderApp("/");
    // The file's first render loads the whole app (about 1.2 s cold), past waitFor's 1 s default (#89 follow-up).
    await screen.findByText("3 deliveries are late on 2 orders", undefined, { timeout: 5000 });
    expect(screen.getByRole("heading", { level: 1, name: "Home" })).toBeTruthy();
    expect(jobs()).toEqual([
      [
        "3 deliveries are late on 2 orders",
        "The due date has passed and the goods are not all sent.",
        "Check",
        "/delivery-tracker?status=overdue",
      ],
      ["1 challan has no invoice", "The goods are sent but not billed yet.", "Make invoice", "/invoice/create"],
      ["Goods worth ₹2.50L are left to send", "Make a challan each time goods go out.", "Make challan", "/dc/create"],
      ["2 mismatches to check", "Some numbers on the papers do not agree.", "Check", "/deviations"],
    ]);
  });

  it("lists only the jobs that exist", async () => {
    dashboardApi(() => ({
      ...SUMMARY,
      overdueCount: 0,
      overduePoCount: 0,
      uninvoicedDcCount: 2,
      pendingDispatchValue: "0",
    }));
    renderApp("/");
    await screen.findByText("2 challans have no invoice");
    expect(jobs().map(([title]) => title)).toEqual(["2 challans have no invoice", "2 mismatches to check"]);
  });

  it("says when nothing is waiting", async () => {
    dashboardApi(() => ({
      ...SUMMARY,
      overdueCount: 0,
      overduePoCount: 0,
      uninvoicedDcCount: 0,
      openFlagCount: 0,
      pendingDispatchValue: "0",
    }));
    renderApp("/");
    await screen.findByText("Nothing is waiting");
    expect(within(work()).queryAllByRole("listitem")).toEqual([]);
    expect(within(work()).getByRole("link", { name: "Get orders from BHEL" }).getAttribute("href")).toBe(
      "/po/ingest-bhel",
    );
  });

  it("shows four figures for the current FY", async () => {
    dashboardApi();
    renderApp("/");
    await screen.findByText("12 days");
    expect(cards()).toEqual([
      ["Value of orders", "₹ rupees 15.00L"],
      ["Invoiced", "₹ rupees 84,001"],
      ["Left to send", "₹ rupees 2.50L"],
      ["Average time, order to receipt", "12 days"],
    ]);
    expect(screen.getByRole("button", { name: "This financial year" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("lists recent documents with their dates, linked by id", async () => {
    dashboardApi();
    renderApp("/");
    const po = await screen.findByRole("link", { name: /Order 4500001/ });
    expect(po.textContent).toBe("Order 450000105/01/2025");
    expect(po.getAttribute("href")).toBe("/po/01J00000000000000000000PA1");
    expect(screen.getByRole("link", { name: /Challan 12/ }).textContent).toBe("Challan 12No date");
    expect(screen.getByRole("link", { name: /Invoice 7/ }).getAttribute("href")).toBe(
      "/invoice/01J00000000000000000000NV1",
    );
  });

  it("shows ordered, sent, accepted and invoiced with their share of the ordered quantity, and what is left", async () => {
    dashboardApi();
    renderApp("/");
    const progress = await screen.findByRole("region", { name: "From order to invoice" });
    await within(progress).findByText("1,000");
    expect(
      within(progress)
        .getAllByRole("term")
        .map((t) => t.parentElement?.textContent),
    ).toEqual(["Ordered1,000", "Sent40040.0%", "Received333.433.3%", "Invoiced25025.0%"]);
    expect(within(progress).getByText(/Left to send/).textContent).toBe("Left to send: 550");
  });

  it("switching the period changes the figures and leaves the waiting work, which covers all time", async () => {
    const ranges: string[] = [];
    dashboardApi((url) => {
      const range = url.searchParams.get("range") ?? "";
      ranges.push(range);
      return range === "month" ? { ...SUMMARY, avgLeadTimeDays: 1, overdueCount: 9 } : SUMMARY;
    });
    renderApp("/");
    await waitFor(() => expect(cards()[3]?.[1]).toBe("12 days"));
    await userEvent.click(screen.getByRole("button", { name: "This month" }));
    // The previous period stays on screen while the next loads.
    expect(cards()[3]?.[1]).not.toBe("—");
    await waitFor(() => expect(cards()[3]?.[1]).toBe("1 day"));
    expect(within(work()).getByText("3 deliveries are late on 2 orders")).toBeTruthy();
    expect(ranges.toSorted()).toEqual(["all", "fy", "month"]);
  });

  it("recent documents keep four row slots whether loading, short or empty (C8)", async () => {
    stubApi({ ...signedIn(true), "GET /api/dashboard/summary": SUMMARY, "GET /api/dashboard/activity": [] });
    renderApp("/");
    const section = await screen.findByRole("region", { name: "Recent documents" });
    await screen.findByText("Nothing yet. Your first order will show here.");
    const slots = Array.from(section.querySelectorAll('[class~="h-12"]'));
    expect(slots.map((s) => s.getAttribute("aria-hidden"))).toEqual([null, "true", "true", "true"]);
  });

  it('says when the summary cannot be read, and shows no figure and no "nothing is waiting"', async () => {
    dashboardApi(() => reply(500, { code: "internal", message: "The database is not reachable." }));
    renderApp("/");
    await waitFor(() =>
      expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([
        "Your work could not be read. The database is not reachable.",
        "The figures could not be read. The database is not reachable.",
      ]),
    );
    expect(cards().map(([, value]) => value)).toEqual(["—", "—", "—", "—"]);
    expect(screen.queryByText("Nothing is waiting")).toBeNull();
  });
});
