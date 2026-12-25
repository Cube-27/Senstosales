// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { type Call, renderApp, signedIn, stubApi } from "./app.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A ULID ending in `tag`. */
const id = (tag: string): string => `01J${"0".repeat(23 - tag.length)}${tag}`;

const flag = (tag: string, over: Record<string, unknown> = {}) => ({
  id: id(`F${tag}`),
  type: "QTY_MISMATCH",
  scopeType: "srv_item",
  scopeId: id(`M${tag}`),
  poId: id("P1"),
  poNumber: "4500001",
  srvId: id("S1"),
  srvNumber: "7000001",
  details: { field: "ord_qty", expected: "10", actual: "5", docIds: [] },
  status: "open",
  note: null,
  openedAt: "2025-05-06T00:00:00.000Z",
  acknowledgedAt: null,
  ...over,
});

const OVER_DISPATCH = flag("2", {
  type: "OVER_DISPATCH",
  scopeType: "po_item",
  srvId: null,
  srvNumber: null,
  details: { field: "dsp_qty", expected: "10", actual: "12.5", docIds: [] },
  openedAt: "2025-05-07T10:15:30.000Z",
});

function deviationsApi(items: unknown[] = [flag("1"), OVER_DISPATCH]) {
  return stubApi({
    ...signedIn(true),
    "GET /api/flags": { items, total: items.length },
    [`POST /api/flags/${id("F1")}/acknowledge`]: { ...flag("1"), status: "acknowledged" },
  });
}

const lists = (calls: Call[]) => calls.filter((c) => c.route === "GET /api/flags");
const bodyRows = () => within(screen.getAllByRole("rowgroup")[1] as HTMLElement).getAllByRole("row");
const cellTexts = (row: HTMLElement) =>
  within(row)
    .getAllByRole("cell")
    .map((c) => c.textContent);

describe("mismatches (SPEC-17 PR 1)", () => {
  it("says what is wrong and what to do for each open flag, with links to its order and receipt", async () => {
    deviationsApi();
    renderApp("/deviations");
    expect(await screen.findByRole("heading", { level: 1, name: "Mismatches" })).toBeTruthy();
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Mismatch",
      "What is wrong, and what to do",
      "Order",
      "Document",
      "Found on",
      "",
    ]);
    await waitFor(() => expect(bodyRows()).toHaveLength(2));
    const [first, second] = bodyRows() as [HTMLElement, HTMLElement];
    expect(cellTexts(first)).toEqual([
      "Quantity differs",
      "The receipt says 5 were ordered. The order says 10.Check the order. If BHEL changed it, get it again.",
      "4500001",
      "Receipt 7000001",
      "06/05/2025",
      "Mark as checked",
    ]);
    expect(cellTexts(second)).toEqual([
      "Sent too much",
      "12.5 sent, but only 10 were ordered.Check the quantities on this order's challans.",
      "4500001",
      "—",
      "07/05/2025",
      "Mark as checked",
    ]);
    expect(within(first).getByRole("link", { name: "4500001" }).getAttribute("href")).toBe(`/po/${id("P1")}`);
    expect(within(first).getByRole("link", { name: "Receipt 7000001" }).getAttribute("href")).toBe(`/srv/${id("S1")}`);
  });

  it("asks for open flags by default and for every flag with Show checked; Clear goes back", async () => {
    const calls = deviationsApi();
    const { router } = renderApp("/deviations");
    await waitFor(() => expect(lists(calls)).toHaveLength(1));
    expect(lists(calls)[0]?.url.searchParams.get("status")).toBe("open");

    await userEvent.click(screen.getByRole("checkbox", { name: "Show checked" }));
    await waitFor(() => expect(lists(calls)).toHaveLength(2));
    expect(lists(calls)[1]?.url.searchParams.get("status")).toBeNull();
    expect(router.state.location.search).toMatchObject({ resolved: true });

    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty("resolved"));
    expect(screen.getByRole("button", { name: "Clear" }).hasAttribute("disabled")).toBe(true);
  });

  it("filters by the URL's type and PO, as a link from another screen does", async () => {
    const calls = deviationsApi();
    renderApp(`/deviations?type=OVER_DISPATCH&poId=${id("P1")}`);
    await waitFor(() => expect(lists(calls)).toHaveLength(1));
    const params = lists(calls)[0]?.url.searchParams;
    expect([params?.get("type"), params?.get("poId"), params?.get("status")]).toEqual([
      "OVER_DISPATCH",
      id("P1"),
      "open",
    ]);
  });

  it("Clear undoes the order and type a link narrowed the list to", async () => {
    const calls = deviationsApi();
    renderApp(`/deviations?type=OVER_DISPATCH&poId=${id("P1")}`);
    await userEvent.click(await screen.findByRole("button", { name: "Clear" }));
    await waitFor(() => expect(lists(calls)).toHaveLength(2));
    const params = lists(calls)[1]?.url.searchParams;
    expect([params?.get("type"), params?.get("poId"), params?.get("status")]).toEqual([null, null, "open"]);
  });

  it("searches by PO number once typing pauses", async () => {
    const calls = deviationsApi();
    renderApp("/deviations");
    await userEvent.type(await screen.findByRole("textbox", { name: "Search order or receipt number" }), "4500");
    await waitFor(() => expect(lists(calls).at(-1)?.url.searchParams.get("q")).toBe("4500"));
  });

  it("marks a flag as checked with an optional note, then reads the list again (INV-59)", async () => {
    const calls = deviationsApi();
    renderApp("/deviations");
    await waitFor(() => expect(bodyRows()).toHaveLength(2));
    await userEvent.click(within(bodyRows()[0] as HTMLElement).getByRole("button", { name: "Mark as checked" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark this mismatch as checked?" });
    expect(within(dialog).getByText("The receipt says 5 were ordered. The order says 10.")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("Note (optional)"), "Checked on site");
    await userEvent.click(within(dialog).getByRole("button", { name: "Mark as checked" }));
    await waitFor(() => expect(lists(calls)).toHaveLength(2));
    expect(calls.filter((c) => c.route.startsWith("POST"))).toEqual([
      expect.objectContaining({ route: `POST /api/flags/${id("F1")}/acknowledge`, body: { note: "Checked on site" } }),
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sends no note when the note is left blank", async () => {
    const calls = deviationsApi();
    renderApp("/deviations");
    await waitFor(() => expect(bodyRows()).toHaveLength(2));
    await userEvent.click(within(bodyRows()[0] as HTMLElement).getByRole("button", { name: "Mark as checked" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark this mismatch as checked?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Mark as checked" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.route.startsWith("POST")).map((c) => c.body)).toEqual([{ note: null }]),
    );
  });

  it("shows a checked flag as Checked, without a button", async () => {
    deviationsApi([flag("1", { status: "acknowledged", acknowledgedAt: "2025-05-08T00:00:00.000Z" })]);
    renderApp("/deviations?resolved=true");
    await screen.findByText("Checked");
    const row = bodyRows()[0] as HTMLElement;
    expect(cellTexts(row).at(-1)).toBe("Checked");
    expect(within(row).queryByRole("button")).toBeNull();
  });
});
