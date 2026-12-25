// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { dcDeleteReason } from "../src/components/modules/delete-reasons.ts";
import { fail, file, renderApp, stubApi } from "./screens.tsx";
import { dc, DC_ID, dcDetail, FY_REF, INVOICE_ID, PO_ID, poDetail, SRV_REF } from "./doc-fixtures.ts";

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

const DETAIL = `GET /api/dc/${DC_ID}`;

function api(detail: () => unknown = () => dcDetail(), extra: Parameters<typeof stubApi>[0] = {}) {
  return stubApi({ [DETAIL]: detail, [`GET /api/po/${PO_ID}`]: () => poDetail(), ...extra });
}

const field = (label: string) => screen.getByText(label, { selector: "label" }).nextElementSibling?.textContent;

/** Delete is off, with `reason` in words beside it. */
function expectDeleteBlocked(reason: string | null) {
  const del = screen.getByRole("button", { name: "Delete" }) as HTMLButtonElement;
  expect(del.disabled).toBe(true);
  expect(reason).not.toBeNull();
  expect(document.getElementById(del.getAttribute("aria-describedby") ?? "")?.textContent).toBe(reason);
}

describe("/dc/:id (SPEC-18 PR 1)", () => {
  it("shows the header, the lines with their value, the totals and the GC line", async () => {
    api();
    renderApp(`/dc/${DC_ID}`);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Delivery challan 17");
    expect(field("Department")).toBe("21");
    expect(field("GC No.")).toBe("17");
    expect(field("GC Date")).toBe("02/05/2025");
    expect(field("Consignee")).toBe("Example Consignee");
    expect(field("Consignee Address")).toBe("2 Example Street");
    expect(field("GST Invoice No.")).toBe("Not made yet");
    const line = screen.getByRole("cell", { name: "20" }).closest("tr") as HTMLElement;
    expect(
      within(line)
        .getAllByRole("cell")
        .map((td) => td.textContent),
    ).toEqual(["20", "Synthetic part 20", "2", "NOS", "—", "40.00", "₹80.00"]);
    // 4 × 100 + 2 × 40; received is each line's PO item received (2 + 0, EC-38).
    expect(screen.getByText("2 items")).toBeTruthy();
    expect(screen.getByText("Value ₹480.00")).toBeTruthy();
    expect(await screen.findByText("Received 2")).toBeTruthy();
    expect(screen.getByText("Sent 6")).toBeTruthy();
    expect(screen.getByText("Guarantee Certificate No. 17 Dt. 02/05/2025")).toBeTruthy();
    expect(screen.getByText("Consignment Value of BHEL PO ₹480.00")).toBeTruthy();
    expect(screen.getByText("First note")).toBeTruthy();
    expect(screen.getByText("Second note")).toBeTruthy();
  });

  it("opens the invoice instead of making another, and disables delete with the reason (INV-28, INV-35)", async () => {
    api(() => dcDetail({ invoice: FY_REF }));
    renderApp(`/dc/${DC_ID}`);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Make invoice" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open invoice INV-17" }).getAttribute("href")).toBe(
      `/invoice/${INVOICE_ID}`,
    );
    expect(field("GST Invoice No.")).toMatch(/^INV-17\s+Dt\. 03\/05\/2025$/);
    expectDeleteBlocked(dcDeleteReason({ invoice: FY_REF, srvs: [] }));
  });

  it("shows the linked SRVs and disables delete while one is linked (INV-35, INV-37)", async () => {
    api(() => dcDetail({ srvs: [SRV_REF] }));
    renderApp(`/dc/${DC_ID}`);
    const srv = await screen.findByRole("link", { name: "5000101" });
    expect(srv.getAttribute("href")).toBe(`/srv/${SRV_REF.id}`);
    expect(screen.getByRole("link", { name: "Make invoice" }).getAttribute("href")).toBe(`/invoice/create?dc=${DC_ID}`);
    expectDeleteBlocked(dcDeleteReason({ invoice: null, srvs: [SRV_REF] }));
  });

  it("cites the invoice the user filled in, as the printed challan does (EC-47)", async () => {
    api(() => dcDetail({ dc: dc({ invoiceNumber: "TYPED-9" }), invoice: FY_REF }));
    renderApp(`/dc/${DC_ID}`);
    await screen.findByRole("heading", { level: 1 });
    expect(field("GST Invoice No.")).toBe("TYPED-9");
    expect(screen.getByText("GST Bill No. TYPED-9")).toBeTruthy();
  });

  it("numbers the remarks as the printed challan does: no empty line, later notes joined onto the sixth (INV-116)", async () => {
    const remarks = ["A", "B", "C", "D"].join("\n\n");
    api(() => dcDetail({ dc: dc({ ourRef: null, remarks }) }));
    renderApp(`/dc/${DC_ID}`);
    const list = await screen.findByRole("region", { name: "Remarks" });
    const lines = within(list).getAllByRole("listitem");
    expect(lines.slice(2).map((li) => li.textContent)).toEqual([
      "4A",
      "5B",
      "6C  D",
      "Consignment Value of BHEL PO ₹480.00",
    ]);
  });

  it("downloads the DC and GC workbooks under the API's names", async () => {
    api(undefined, {
      [`GET /api/dc/${DC_ID}/excel`]: () => file("DC_17.xlsx"),
      [`GET /api/dc/${DC_ID}/gc-excel`]: () => file("GC_17.xlsx"),
    });
    renderApp(`/dc/${DC_ID}`);
    await screen.findByRole("heading", { level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Challan Excel" }));
    await waitFor(() => expect(saved.names).toEqual(["DC_17.xlsx"]));
    fireEvent.click(screen.getByRole("button", { name: "GC Excel" }));
    await waitFor(() => expect(saved.names).toEqual(["DC_17.xlsx", "GC_17.xlsx"]));
  });

  it("edits header fields in a dialog and saves them with the version, never the lines (INV-33)", async () => {
    let stored = dcDetail();
    const calls = api(() => stored, {
      [`PUT /api/dc/${DC_ID}`]: (call) => {
        stored = dcDetail({ dc: dc({ consigneeName: "Example Consignee Two", version: 4 }) });
        return { ...dc(), consigneeName: "Example Consignee Two", version: 4, ...(call.body as object) };
      },
    });
    renderApp(`/dc/${DC_ID}`);
    await screen.findByRole("heading", { level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Change details" }));
    const dialog = await screen.findByRole("dialog", { name: "Change challan 17" });
    fireEvent.change(within(dialog).getByLabelText("Consignee"), { target: { value: "Example Consignee Two" } });
    fireEvent.change(within(dialog).getByLabelText("Department"), { target: { value: "" } });
    // The invoice the DC sheet cites, filled in by the user (EC-47).
    fireEvent.change(within(dialog).getByLabelText("GST Invoice No."), { target: { value: " INV-17 " } });
    fireEvent.change(within(dialog).getByLabelText("Lot No."), { target: { value: "12345 - Example Agency" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      ...dc(),
      id: undefined,
      poId: undefined,
      financialYear: undefined,
      createdAt: undefined,
      consigneeName: "Example Consignee Two",
      departmentNo: null,
      invoiceNumber: "INV-17",
      lotNo: "12345 - Example Agency",
    });
    expect(await screen.findByText("Example Consignee Two")).toBeTruthy();
  });

  it("sends a blank GC number for the DC's own (INV-26) and keeps the dialog open with the API's refusal", async () => {
    const calls = api(undefined, {
      [`PUT /api/dc/${DC_ID}`]: () => fail(409, "gc-number-taken", "GC 9 already exists in FY 2025-26."),
    });
    renderApp(`/dc/${DC_ID}`);
    await screen.findByRole("heading", { level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Change details" }));
    const dialog = await screen.findByRole("dialog", { name: "Change challan 17" });
    fireEvent.change(within(dialog).getByLabelText("GC No."), { target: { value: " " } });
    fireEvent.change(within(dialog).getByLabelText("Consignee"), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("alert").textContent).toBe("GC 9 already exists in FY 2025-26."),
    );
    expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({ gcNumber: null, consigneeName: null });
  });

  it("deletes a DC with no links after confirmation and goes back to the list", async () => {
    const calls = api(undefined, {
      [`DELETE /api/dc/${DC_ID}`]: () => ({ ok: true }),
      "GET /api/dc": () => ({ items: [], total: 0 }),
      "GET /api/dc/stats": () => ({ count: 0, dspQty: "0", value: "0", rcdQty: "0" }),
    });
    const { router } = renderApp(`/dc/${DC_ID}`);
    await screen.findByRole("heading", { level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete challan 17?" });
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/dc"));
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.path)).toEqual([`/api/dc/${DC_ID}`]);
  });
});
