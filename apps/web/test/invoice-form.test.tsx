// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { type Call, fail, renderApp, stubApi } from "./screens.tsx";
import {
  DC_ID,
  DC_ITEM_A,
  DC_ITEM_B,
  DC_REF,
  invoice,
  INVOICE_HEADER,
  INVOICE_ID,
  invoiceDetail,
  ITEM_A,
  ITEM_B,
  itemInfo,
  PO_ID,
  PO_REF,
} from "./doc-fixtures.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const HEADER = INVOICE_HEADER;
const BLANK_BUYER = { buyerName: null, buyerGstin: null, buyerAddress: null, buyerState: null, buyerStateCode: null };

const previewLine = (poItemId: string, dcItemId: string | null, no: number, rate: string, qty: string | null) => ({
  ...itemInfo(no, rate),
  poItemId,
  dcItemId,
  qty,
  uninvoicedQty: no === 10 ? "6" : "5",
  // The settings' default HSN; packets from the DC line.
  hsn: "0000",
  packets: dcItemId === null ? null : 2,
});

const FROM_DC = {
  po: PO_REF,
  dc: DC_REF,
  header: HEADER,
  cgstPct: "9",
  sgstPct: "9",
  lines: [previewLine(ITEM_A, DC_ITEM_A, 10, "100", "4"), previewLine(ITEM_B, DC_ITEM_B, 20, "40", "2")],
};

const FROM_PO = {
  ...FROM_DC,
  dc: null,
  header: { ...HEADER, ...BLANK_BUYER },
  lines: [previewLine(ITEM_A, null, 10, "100", null), previewLine(ITEM_B, null, 20, "40", null)],
};

const BUYERS = [
  {
    id: "01J00000000000000000000060",
    unitName: "Example Buyer Unit",
    state: "Example State",
    stateCode: "99",
    gstin: "TESTGSTIN0002",
  },
];

type Handlers = Parameters<typeof stubApi>[0];

function api(extra: Handlers = {}, taken: (call: Call) => boolean = () => false) {
  return stubApi({
    [`GET /api/invoice/preview/dc/${DC_ID}`]: () => FROM_DC,
    [`GET /api/invoice/preview/po/${PO_ID}`]: () => FROM_PO,
    "GET /api/buyers": () => BUYERS,
    "GET /api/invoice/number-check": (call) => ({ taken: taken(call), financialYear: "2025-26" }),
    [`GET /api/invoice/${INVOICE_ID}`]: () => invoiceDetail(),
    ...extra,
  });
}

async function fill(number: string) {
  fireEvent.change(await screen.findByLabelText("Invoice No."), { target: { value: number } });
  const dated = screen.getByLabelText("Dated");
  fireEvent.change(dated, { target: { value: "03/05/2025" } });
  fireEvent.blur(dated);
}

const saveButton = () => screen.getByRole("button", { name: "Save invoice" }) as HTMLButtonElement;
const cells = (name: string) =>
  within(screen.getByRole("cell", { name }).closest("tr") as HTMLElement)
    .getAllByRole("cell")
    .map((td) => td.textContent);
/** The Total row: quantity, taxable value, central tax, state tax, total. */
const totalRow = () => cells("Total").filter((text) => text !== "" && text !== "Total");
const value = (label: string) => screen.getByText(label, { selector: "label" }).nextElementSibling?.textContent;

describe("/invoice/create (SPEC-18 PR 4)", () => {
  it("from a DC: no number, the DC's lines locked at the DC qty and PO rate, totals from the domain (INV-27, INV-29)", async () => {
    api();
    renderApp(`/invoice/create?dc=${DC_ID}`);
    expect(((await screen.findByLabelText("Invoice No.")) as HTMLInputElement).value).toBe("");
    expect(cells("Synthetic part 10")).toEqual([
      "10",
      "Synthetic part 10",
      // The HSN and packets inputs.
      "",
      "",
      "4",
      "100.00",
      "NOS",
      "₹400.00",
      "₹36.00",
      "₹36.00",
      "₹472.00",
    ]);
    expect(screen.queryByLabelText("Quantity of item 10")).toBeNull();
    expect(totalRow()).toEqual(["6", "₹480.00", "₹43.20", "₹43.20", "₹566.40"]);
    expect(screen.getByRole("columnheader", { name: "Central Tax 9%" })).toBeTruthy();
    expect(screen.getByText("Invoice for 2 items. Total ₹566.40")).toBeTruthy();
    expect(screen.getByRole("link", { name: "17" }).getAttribute("href")).toBe(`/dc/${DC_ID}`);
    // What the app knows is filled in, in its printed place.
    expect([value("Challan Date"), value("Buyer's Order No."), value("Order Date")]).toEqual([
      "02/05/2025",
      "4100000101",
      "05/04/2025",
    ]);
    expect((screen.getByLabelText("Buyer") as HTMLInputElement).value).toBe("Example Buyer Unit");
    expect(within(screen.getByRole("group", { name: "Supplier" })).getByText("Example Supplier")).toBeTruthy();
  });

  it("saves the DC's lines without a pop-up and opens the invoice", async () => {
    let body: unknown;
    const calls = api({
      "POST /api/invoice": (call) => {
        body = call.body;
        return invoice();
      },
    });
    const { router } = renderApp(`/invoice/create?dc=${DC_ID}`);
    await fill("INV-17");
    fireEvent.change(screen.getByLabelText("SRV No"), { target: { value: "5000101" } });
    expect((screen.getByLabelText("HSN of item 10") as HTMLInputElement).value).toBe("0000");
    expect((screen.getByLabelText("Packets of item 10") as HTMLInputElement).value).toBe("2");
    fireEvent.change(screen.getByLabelText("HSN of item 20"), { target: { value: "1111" } });
    fireEvent.change(screen.getByLabelText("Packets of item 20"), { target: { value: "" } });
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(router.state.location.pathname).toBe(`/invoice/${INVOICE_ID}`));
    const paths = () => calls.map((c) => `${c.method} ${c.path}`);
    await waitFor(() => expect(paths()).toContain(`GET /api/invoice/${INVOICE_ID}`));
    // The DC's preview is not asked again once the DC has its invoice: it would be refused with a 409 (UI-MISC).
    expect(paths().filter((p) => p === `GET /api/invoice/preview/dc/${DC_ID}`)).toHaveLength(1);
    expect(body).toEqual({
      ...HEADER,
      number: "INV-17",
      invoiceDate: "2025-05-03",
      srvNo: "5000101",
      kind: "dc",
      dcId: DC_ID,
      lines: [
        { dcItemId: DC_ITEM_A, qty: "4", rate: "100", hsn: "0000", packets: 2 },
        { dcItemId: DC_ITEM_B, qty: "2", rate: "40", hsn: "1111", packets: null },
      ],
    });
  });

  it("from a PO: any quantity over the uninvoiced one, the buyer picked from the units (INV-05, INV-31)", async () => {
    let body: unknown;
    api({
      "POST /api/invoice": (call) => {
        body = call.body;
        return invoice({ kind: "direct", dcId: null });
      },
    });
    renderApp(`/invoice/create?po=${PO_ID}`);
    await fill("INV-18");
    expect(screen.getByText("Left: 6")).toBeTruthy();
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Choose the buyer."));
    const buyer = screen.getByLabelText("Buyer", { selector: "input" });
    expect(document.activeElement).toBe(buyer);
    fireEvent.change(buyer, { target: { value: "Example" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Example Buyer Unit/ }));
    expect((screen.getByLabelText("GSTIN/UIN") as HTMLInputElement).value).toBe("TESTGSTIN0002");
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Type a quantity for at least one item."));
    // 8 against 6 uninvoiced: no cap (A-7).
    fireEvent.change(screen.getByLabelText("Quantity of item 10"), { target: { value: "8" } });
    expect(totalRow().at(-1)).toBe("₹944.00");
    expect(screen.getByText("Invoice for 1 of 2 items. Total ₹944.00")).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => expect(body).toBeDefined());
    expect(body).toMatchObject({
      buyerName: "Example Buyer Unit",
      buyerGstin: "TESTGSTIN0002",
      buyerState: "Example State",
      buyerStateCode: "99",
      kind: "direct",
      poId: PO_ID,
      lines: [{ poItemId: ITEM_A, qty: "8", hsn: "0000", packets: null }],
    });
  });

  it("marks a taken number and keeps Save disabled while it is (INV-22)", async () => {
    const calls = api({}, (call) => call.query["number"] === "INV-17");
    renderApp(`/invoice/create?dc=${DC_ID}`);
    await fill("INV-17");
    expect(await screen.findByText("Already used")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    expect(calls.find((c) => c.path === "/api/invoice/number-check")?.query).toEqual({
      number: "INV-17",
      date: "2025-05-03",
    });
  });

  it("shows the API's collision message in place when the save is refused (INV-22)", async () => {
    api({
      "POST /api/invoice": () => fail(409, "invoice-number-taken", "Invoice INV-17 already exists in FY 2025-26."),
    });
    renderApp(`/invoice/create?dc=${DC_ID}`);
    await fill("INV-17");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("Invoice INV-17 already exists in FY 2025-26."),
    );
    expect(screen.getByText("Already used")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    // The same number in another FY is free (INV-22).
    const dated = screen.getByLabelText("Dated");
    fireEvent.change(dated, { target: { value: "03/05/2026" } });
    fireEvent.blur(dated);
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    expect(screen.queryByText("Already used")).toBeNull();
  });

  it("an invoice the DC got meanwhile is refused in place without marking the number", async () => {
    api({ "POST /api/invoice": () => fail(409, "dc-has-invoice", "This DC already has an invoice.") });
    renderApp(`/invoice/create?dc=${DC_ID}`);
    await fill("INV-17");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("This DC already has an invoice."));
    expect(screen.queryByText("Already used")).toBeNull();
    expect(saveButton().disabled).toBe(false);
  });

  it("without a source, offers the DC/PO search and an empty sheet in the same layout", async () => {
    api();
    renderApp("/invoice/create");
    expect(await screen.findByText("Type the challan or order number to begin.")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Type the challan or order number" })).toBeTruthy();
    expect(screen.getByText("Type the challan or order number above.")).toBeTruthy();
    expect(screen.getByLabelText("Invoice No.")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  const hit = (over: object) => ({
    type: "dc",
    id: DC_ID,
    number: "17",
    financialYear: "2025-26",
    date: "2025-05-02",
    party: null,
    match: "17",
    status: null,
    hasFlags: false,
    qty: null,
    value: null,
    links: { dcs: [], invoices: [], srvs: [], po: null },
    ...over,
  });
  it("links the challan whose whole number is typed, on Enter, with no Link button", async () => {
    api({ "GET /api/search": () => [hit({ id: DC_ITEM_A, number: "170" }), hit({})] });
    const { router } = renderApp("/invoice/create");
    const box = await screen.findByRole("combobox", { name: "Type the challan or order number" });
    expect(document.activeElement).toBe(box);
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "17" } });
    await screen.findByRole("option", { name: /170/ });
    expect(screen.queryByRole("button", { name: "Link" })).toBeNull();
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(router.state.location.search).toEqual({ dc: DC_ID }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Invoice No.")));
  });

  it("keeps what was typed before the challan was picked, the buyer whole, and Back leaves in one step", async () => {
    const other = { ...BUYERS[0], id: "01J00000000000000000000061", unitName: "Other Unit", gstin: "TESTGSTIN0009" };
    api({ "GET /api/search": () => [hit({})], "GET /api/buyers": () => [...BUYERS, other] });
    const { router } = renderApp("/invoice/create");
    await fill("INV-17");
    fireEvent.change(screen.getByLabelText("Buyer", { selector: "input" }), { target: { value: "Other" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Other Unit/ }));
    const before = router.history.length;
    const box = screen.getByRole("combobox", { name: "Type the challan or order number" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "17" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /17/ }));
    await screen.findByText("Invoice for 2 items. Total ₹566.40");
    expect(router.history).toHaveLength(before);
    const typed = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
    expect(["Invoice No.", "Dated", "Buyer", "GSTIN/UIN", "Buyer Address"].map(typed)).toEqual([
      "INV-17",
      "03/05/2025",
      "Other Unit",
      "TESTGSTIN0009",
      // The challan's own buyer's address is not put beside another buyer's name.
      "",
    ]);
    expect(["HSN of item 10", "Packets of item 10"].map(typed)).toEqual(["0000", "2"]);
  });

  it("leaving asks only once something is typed", async () => {
    api({ "GET /api/invoice": () => ({ items: [], total: 0 }) });
    const { router } = renderApp(`/invoice/create?dc=${DC_ID}`);
    await screen.findByLabelText("Invoice No.");
    const goTo = (name: string) => fireEvent.click(screen.getByRole("link", { name }));
    goTo("Invoices");
    await waitFor(() => expect(router.state.location.pathname).toBe("/invoice"));
    await router.navigate({ to: "/invoice/create", search: { dc: DC_ID } });
    await fill("INV-17");
    goTo("Invoices");
    expect(
      await screen.findByText("This invoice is not saved. If you leave now, what you typed is lost."),
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe("/invoice/create");
  });

  it("says what is missing and goes to its cell", async () => {
    const calls = api();
    renderApp(`/invoice/create?dc=${DC_ID}`);
    await screen.findByLabelText("Invoice No.");
    fireEvent.click(saveButton());
    expect(screen.getByRole("alert").textContent).toBe("Type the invoice number.");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Invoice No.")));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("packets that are not a whole number mark the cell and stop the save", async () => {
    const calls = api();
    renderApp(`/invoice/create?dc=${DC_ID}`);
    await fill("INV-17");
    const cell = screen.getByLabelText("Packets of item 20");
    fireEvent.change(cell, { target: { value: "2.5" } });
    expect(cell.getAttribute("aria-invalid")).toBe("true");
    fireEvent.click(saveButton());
    expect(screen.getByRole("alert").textContent).toBe("Item 20: type packets as a whole number, or leave it empty.");
    await waitFor(() => expect(document.activeElement).toBe(cell));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("moves with Enter and the arrows, and pastes a block from Excel over the grid", async () => {
    api();
    renderApp(`/invoice/create?po=${PO_ID}`);
    const first = await screen.findByLabelText("HSN of item 10");
    first.focus();
    const press = (key: string) => fireEvent.keyDown(document.activeElement as HTMLElement, { key });
    const at = () => document.activeElement?.getAttribute("aria-label");
    press("Enter");
    expect(at()).toBe("HSN of item 20");
    press("ArrowRight");
    press("ArrowRight");
    expect(at()).toBe("Quantity of item 20");
    press("ArrowUp");
    expect(at()).toBe("Quantity of item 10");
    fireEvent.paste(first, { clipboardData: { getData: () => "1111\t2\t3\r\n2222\t1\t1,000\r\n" } });
    const typed = (item: number) =>
      ["HSN", "Packets", "Quantity"].map(
        (c) => (screen.getByLabelText(`${c} of item ${item}`) as HTMLInputElement).value,
      );
    expect([typed(10), typed(20)]).toEqual([
      ["1111", "2", "3"],
      ["2222", "1", "1000"],
    ]);
    // Item 20 has 5 left: said, not refused (INV-05).
    expect(screen.getByText("More than what is left: item 20. You can still save.")).toBeTruthy();
  });

  it("starts a new line in the address with Alt+Enter, and moves on with Enter", async () => {
    api();
    renderApp(`/invoice/create?dc=${DC_ID}`);
    const address = (await screen.findByLabelText("Buyer Address")) as HTMLTextAreaElement;
    address.focus();
    address.setSelectionRange(address.value.length, address.value.length);
    fireEvent.keyDown(address, { key: "Enter", altKey: true });
    expect(address.value).toBe("3 Example Avenue\n");
    fireEvent.keyDown(address, { key: "Enter" });
    expect(document.activeElement).toBe(screen.getByLabelText("GSTIN/UIN"));
  });
});
