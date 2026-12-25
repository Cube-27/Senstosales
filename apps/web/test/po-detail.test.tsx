// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { entryAllow } from "../src/components/modules/po/PODetailLots.tsx";
import { fail, renderApp, stubApi } from "./screens.tsx";
import { detail, flag, item, ITEM_A, po, PO_ID } from "./po-fixtures.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DETAIL_PATH = `GET /api/po/${PO_ID}`;
const table = (name: string) => within(screen.getByRole("region", { name }));
const itemRow = (no: number) =>
  table("Items")
    .getAllByRole("row")
    .find((tr) => tr.querySelector("td")?.textContent === String(no)) as HTMLElement;
const lotRow = (no: number) =>
  table("Rates and due dates")
    .getAllByRole("row")
    .find((tr) => tr.querySelector("td")?.textContent === String(no)) as HTMLElement;
const cells = (tr: HTMLElement) =>
  within(tr)
    .getAllByRole("cell")
    .map((td) => td.textContent);

describe("entryAllow (INV-46)", () => {
  it.each([
    [{ entryAllowDate: "2025-01-20", entryAllowNote: null }, "20/01/2025"],
    [{ entryAllowDate: null, entryAllowNote: "PO Short Closed" }, "PO Short Closed"],
    [{ entryAllowDate: null, entryAllowNote: null }, "—"],
  ] as const)("%o -> %s", (lot, expected) => {
    expect(entryAllow(lot as Parameters<typeof entryAllow>[0])).toBe(expected);
  });
});

describe("/po/:id (SPEC-16 PR 2)", () => {
  it("shows each item's quantities and status, a cancelled item as Cancelled (INV-63, INV-65)", async () => {
    stubApi({ [DETAIL_PATH]: () => detail() });
    renderApp(`/po/${PO_ID}`);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Purchase order 4100000101");
    expect(
      table("Items")
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["Item", "Material", "Ordered", "Sent", "Left to send", "Received", "Rejected", "Status"]);
    expect(cells(itemRow(10)).slice(0, 7)).toEqual([
      "10",
      "SYN100010Synthetic valve body",
      "10",
      "4Change",
      "6",
      "2",
      "0",
    ]);
    expect(within(itemRow(10)).getByText("Pending")).toBeTruthy();
    expect(within(itemRow(20)).getByText("Cancelled")).toBeTruthy();
    // max(sent 4, received 2) of 15 ordered (INV-73).
    expect(screen.getByText("27% supplied")).toBeTruthy();
  });

  it("puts the items before everything else, with Make challan as the main button", async () => {
    stubApi({ [DETAIL_PATH]: () => detail({ flags: [flag()] }) });
    renderApp(`/po/${PO_ID}`);
    const main = await screen.findByRole("link", { name: "Make challan" });
    expect(main.getAttribute("href")).toBe(`/dc/create?po=${PO_ID}`);
    expect(screen.getByRole("link", { name: "Make invoice" }).getAttribute("href")).toBe(`/invoice/create?po=${PO_ID}`);
    expect(
      within(screen.getByRole("main"))
        .getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(["Items", "Mismatches", "Documents for this order", "Rates and due dates", "Order details"]);
  });

  it("links the order's challans, invoices and receipts (INV-73)", async () => {
    const doc = (id: string, number: string) => ({ id, number, date: "2025-05-02", financialYear: "2025-26" });
    const [dc, srv] = ["01J00000000000000000000030", "01J00000000000000000000050"];
    stubApi({
      [DETAIL_PATH]: () => detail({ linked: { dcs: [doc(dc, "17")], invoices: [], srvs: [doc(srv, "5000101")] } }),
    });
    renderApp(`/po/${PO_ID}`);
    const docs = within(await screen.findByRole("region", { name: "Documents for this order" }));
    expect(docs.getByRole("link", { name: "17" }).getAttribute("href")).toBe(`/dc/${dc}`);
    expect(docs.getByRole("link", { name: "5000101" }).getAttribute("href")).toBe(`/srv/${srv}`);
    expect(docs.getByText("Challans (1)")).toBeTruthy();
    expect(docs.getByText("No invoice yet")).toBeTruthy();
  });

  it("disables Delete with the reason beside it while challans or invoices exist (INV-35)", async () => {
    const doc = (n: number) => ({
      id: `01J0000000000000000000006${n}`,
      number: String(n),
      date: "2025-05-02",
      financialYear: "2025-26",
    });
    stubApi({ [DETAIL_PATH]: () => detail({ linked: { dcs: [doc(1)], invoices: [doc(2), doc(3)], srvs: [] } }) });
    renderApp(`/po/${PO_ID}`);
    const del = await screen.findByRole("button", { name: "Delete order" });
    expect(del.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("You cannot delete this order: it has 1 challan and 2 invoices.")).toBeTruthy();
  });

  it("deletes after a confirmation and goes to the list; a refusal shows the server's reason", async () => {
    let refuse = true;
    const calls = stubApi({
      [DETAIL_PATH]: () => detail(),
      "GET /api/po": () => ({ items: [], total: 0 }),
      [`DELETE /api/po/${PO_ID}`]: () =>
        refuse ? fail(409, "delete-blocked", "This PO has delivery challans. Delete them first.") : { ok: true },
    });
    const { router } = renderApp(`/po/${PO_ID}`);
    fireEvent.click(await screen.findByRole("button", { name: "Delete order" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(await screen.findByText("This PO has delivery challans. Delete them first.")).toBeTruthy();
    refuse = false;
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/po"));
    expect(await screen.findByText("Deleted order 4100000101.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(2);
  });

  it("shows a GEMC rate at 5 dp, with the rate as the cell's title (D-0626)", async () => {
    stubApi({ [DETAIL_PATH]: () => detail({ po: po({ isGemc: true }), items: [item({ rate: "719.2" })] }) });
    renderApp(`/po/${PO_ID}`);
    const rate = await within(await waitFor(() => lotRow(10))).findByText("719.20000");
    expect(rate.closest("td")?.getAttribute("title")).toBe("719.20000");
  });

  it("shows a lot's entry-allow note in place of the date (INV-46)", async () => {
    stubApi({ [DETAIL_PATH]: () => detail() });
    renderApp(`/po/${PO_ID}`);
    await screen.findByRole("region", { name: "Rates and due dates" });
    expect(cells(lotRow(10))).toEqual(["10", "NOS", "100.00", "1", "10", "01/02/2025", "D1", "20/01/2025"]);
    expect(cells(lotRow(20)).at(-1)).toBe("PO Short Closed");
  });

  it("highlights a flagged item and marks the manual-adjustment overlap (INV-57, INV-60)", async () => {
    stubApi({
      [DETAIL_PATH]: () =>
        detail({
          flags: [
            flag(),
            flag({
              id: "01J00000000000000000000014",
              type: "MANUAL_ADJUSTMENT_OVERLAP",
              details: { field: "manual_dispatched_qty", expected: null, actual: "4", docIds: [] },
            }),
          ],
        }),
    });
    renderApp(`/po/${PO_ID}`);
    await screen.findByRole("region", { name: "Items" });
    expect([itemRow(10).dataset["highlighted"], itemRow(20).dataset["highlighted"]]).toEqual(["true", undefined]);
    expect(within(itemRow(10)).getByText("Mismatch").getAttribute("title")).toBe(
      "Sent more than ordered, May be counted twice",
    );
    const mismatches = within(screen.getByRole("region", { name: "Mismatches" }));
    expect(mismatches.getByText("Item 10: Sent more than ordered")).toBeTruthy();
    expect(mismatches.getByText(/^Sent 12\. Ordered 10\./)).toBeTruthy();
    expect(
      mismatches.getByText(/^You typed 4 as sent without a challan\. A challan was made after that\./),
    ).toBeTruthy();
  });

  it("saves the manual dispatched quantity and shows the recomputed Sent and Left to send (INV-08)", async () => {
    let saved = false;
    const calls = stubApi({
      [DETAIL_PATH]: () =>
        saved
          ? detail({
              items: [item({ manualDispatchedQty: "3", manualNote: "Sent by hand", dspQty: "7", balanceQty: "3" })],
            })
          : detail({ items: [item()] }),
      [`PUT /api/po/${PO_ID}/items/${ITEM_A}/manual-dispatched`]: () => {
        saved = true;
        return item({ manualDispatchedQty: "3", dspQty: "7", balanceQty: "3" });
      },
    });
    renderApp(`/po/${PO_ID}`);
    fireEvent.click(await screen.findByRole("button", { name: "Change sent quantity of item 10" }));
    fireEvent.change(await screen.findByLabelText("Sent without a challan"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Sent by hand" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(cells(itemRow(10)).slice(2, 5)).toEqual(["10", "7Change", "3"]));
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ qty: "3", note: "Sent by hand" });
  });

  it("resolves a flag in place, though the refetched page no longer lists it (INV-59, C8)", async () => {
    let acknowledged = false;
    const calls = stubApi({
      // The API lists open flags only: once acknowledged, the flag is gone from the detail.
      [DETAIL_PATH]: () => detail({ flags: acknowledged ? [] : [flag()] }),
      "POST /api/flags/01J00000000000000000000013/acknowledge": () => {
        acknowledged = true;
        return { ...flag(), status: "acknowledged" };
      },
    });
    renderApp(`/po/${PO_ID}`);
    expect(await screen.findByText("Item 10: Sent more than ordered")).toBeTruthy();
    expect(screen.getByText(/Found on 02\/02\/2025/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark as checked" }));
    expect(await screen.findByText("Checked")).toBeTruthy();
    await waitFor(() => expect(calls.filter((c) => c.path === `/api/po/${PO_ID}`).length).toBeGreaterThan(1));
    expect(screen.getByRole("region", { name: "Mismatches" })).toBeTruthy();
    expect(screen.getByText("Item 10: Sent more than ordered")).toBeTruthy();
    expect(screen.getByText("Checked")).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ note: null });
  });

  it("shows the header fields the PO page has, and leaves out the empty ones", async () => {
    stubApi({ [DETAIL_PATH]: () => detail() });
    renderApp(`/po/${PO_ID}`);
    const panel = within(await screen.findByRole("region", { name: "Order details" }));
    for (const text of ["900101", "Example Engineering Works", "ENQ-1", "Synthetic remarks."]) {
      expect(panel.getByText(text)).toBeTruthy();
    }
    expect(panel.queryByText("Quotation no.")).toBeNull();
    expect(panel.queryByText("—")).toBeNull();
  });
});
