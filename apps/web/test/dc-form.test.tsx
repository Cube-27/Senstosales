// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";

import { type Call, fail, renderApp, stubApi } from "./screens.tsx";
import { dc, DC_ID, dcDetail, ITEM_A, ITEM_B, PO_ID, PO_REF, poDetail } from "./doc-fixtures.ts";

const DEFAULTS = {
  ourRef: "REF-1",
  departmentNo: null,
  consigneeName: "Example Consignee",
  consigneeGstin: null,
  consigneeAddress: null,
  inspectionCompany: null,
  ewayBillNo: null,
  vehicleNo: null,
  lrNo: null,
  transporter: null,
  modeOfTransport: null,
  remarks: null,
  invoiceNumber: null,
  invoiceDate: null,
  lotNo: null,
  supplierName: "Example Supplier",
  supplierAddress: "1 Example Road",
  supplierGstin: "TESTGSTIN0001",
  supplierContact: "Example Contact",
};

const dispatchableItem = (id: string, no: number, ordQty: string, dspQty: string, balanceQty: string) => ({
  id,
  ordQty,
  dspQty,
  rcdQty: "0",
  balanceQty,
  status: "Pending",
  poItemNo: no,
  materialCode: `SYN1000${no}`,
  description: `Synthetic part ${no}`,
  drawingNo: null,
  unit: "NOS",
  rate: no === 10 ? "100" : "40",
});

const DISPATCHABLE = {
  po: PO_REF,
  defaults: DEFAULTS,
  items: [dispatchableItem(ITEM_A, 10, "10", "4", "6"), dispatchableItem(ITEM_B, 20, "5", "0", "5")],
};

type Handlers = Parameters<typeof stubApi>[0];

function api(extra: Handlers = {}, taken: (call: Call) => boolean = () => false) {
  return stubApi({
    [`GET /api/dc/dispatchable/${PO_ID}`]: () => DISPATCHABLE,
    "GET /api/dc/number-check": (call) => ({ taken: taken(call), financialYear: "2025-26" }),
    [`GET /api/dc/${DC_ID}`]: () => dcDetail(),
    [`GET /api/po/${PO_ID}`]: () => poDetail(),
    ...extra,
  });
}

const typeDate = (label: string, text: string) => {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
};

async function fill(number: string) {
  fireEvent.change(await screen.findByLabelText("Challan No."), { target: { value: number } });
  typeDate("Date", "02/05/2025");
}

const save = () => fireEvent.click(screen.getByRole("button", { name: "Save challan" }));

describe("/dc/create (SPEC-18 PR 2)", () => {
  it("starts with no number and every item at 0, showing each item's balance (INV-27)", async () => {
    api();
    renderApp(`/dc/create?po=${PO_ID}`);
    expect(((await screen.findByLabelText("Challan No.")) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("GC No.") as HTMLInputElement).value).toBe("");
    const row = screen.getByRole("cell", { name: "Synthetic part 10" }).closest("tr") as HTMLElement;
    expect(
      within(row)
        .getAllByRole("cell")
        .map((td) => td.textContent),
    ).toEqual(["10", "Synthetic part 10", "10", "6", "", "NOS", "", "₹0.00"]);
    expect((screen.getByLabelText("Consignee") as HTMLInputElement).value).toBe("Example Consignee");
  });

  it("saves a dispatch over what is left, saying so first, GC following the DC number (INV-26, INV-32, C6)", async () => {
    let body: unknown;
    api({
      "POST /api/dc": (call) => {
        body = call.body;
        return dc();
      },
    });
    const { router } = renderApp(`/dc/create?po=${PO_ID}`);
    await fill("17");
    expect((screen.getByLabelText("GC No.") as HTMLInputElement).value).toBe("17");
    // 12 against a balance of 6: no cap; the flag comes back after save (A-7).
    fireEvent.change(screen.getByLabelText("Quantity of item 10"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Packets of item 10"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Lot No."), { target: { value: " 12345 - Example Agency " } });
    expect(screen.getByText("Guarantee Certificate No. 17 Dt. 02/05/2025")).toBeTruthy();
    expect(screen.getByText("Consignment Value of BHEL PO ₹1,200.00")).toBeTruthy();
    expect(screen.getByText("Sending 12 in 1 of 2 items. Value ₹1,200.00")).toBeTruthy();
    expect(screen.getByText("More than what is left: item 10. You can still save.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Note 1"), { target: { value: "Packed in two cases" } });
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Save challan" }) as HTMLButtonElement).disabled).toBe(false),
    );
    save();
    await waitFor(() => expect(router.state.location.pathname).toBe(`/dc/${DC_ID}`));
    expect(body).toEqual({
      ...DEFAULTS,
      poId: PO_ID,
      number: "17",
      dcDate: "2025-05-02",
      gcNumber: null,
      gcDate: null,
      lotNo: "12345 - Example Agency",
      remarks: "Packed in two cases",
      items: [{ poItemId: ITEM_A, dspQty: "12", packets: 3 }],
    });
  });

  it("shows the Dimension Report line once Our Ref is typed, in a row that is always there (INV-116, C8)", async () => {
    api();
    renderApp(`/dc/create?po=${PO_ID}`);
    const lines = within(await screen.findByRole("region", { name: "Remarks" })).getAllByRole("listitem");
    fireEvent.change(screen.getByLabelText("Our Ref"), { target: { value: " " } });
    expect(lines[2]?.textContent).toBe("");
    fireEvent.change(screen.getByLabelText("Our Ref"), { target: { value: "REF-1" } });
    expect(lines[2]?.textContent).toBe("3Dimension Report REF-1");
  });

  it("adds and removes note rows, saving only the ones left", async () => {
    let body: unknown;
    api({
      "POST /api/dc": (call) => {
        body = call.body;
        return dc();
      },
    });
    renderApp(`/dc/create?po=${PO_ID}`);
    await fill("17");
    fireEvent.change(screen.getByLabelText("Quantity of item 10"), { target: { value: "1" } });
    // Three rows, as on the printed challan, and one more.
    fireEvent.click(screen.getByRole("button", { name: "Add another note" }));
    for (const [i, value] of ["A", "B", "C", "D"].entries()) {
      fireEvent.change(screen.getByLabelText(`Note ${i + 1}`), { target: { value } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Remove note 2" }));
    expect([1, 2, 3].map((n) => (screen.getByLabelText(`Note ${n}`) as HTMLInputElement).value)).toEqual([
      "A",
      "C",
      "D",
    ]);
    expect(screen.queryByLabelText("Note 4")).toBeNull();
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Save challan" }) as HTMLButtonElement).disabled).toBe(false),
    );
    save();
    await waitFor(() => expect(body).toMatchObject({ remarks: "A\n\nC\n\nD" }));
  });

  it("marks a taken number and keeps Save disabled while it is (INV-22)", async () => {
    const calls = api({}, (call) => call.query["number"] === "17");
    renderApp(`/dc/create?po=${PO_ID}`);
    await fill("17");
    expect(await screen.findByText("Already used")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save challan" }) as HTMLButtonElement).disabled).toBe(true);
    // More than what is left too: the bar says what stops the save, not that it can be saved.
    fireEvent.change(screen.getByLabelText("Quantity of item 10"), { target: { value: "12" } });
    expect(screen.getByText("This challan number is already used. Type another number.")).toBeTruthy();
    expect(screen.queryByText(/You can still save/)).toBeNull();
    expect(calls.find((c) => c.path === "/api/dc/number-check")?.query).toEqual({ number: "17", date: "2025-05-02" });
  });

  it("shows the API's collision message in place when the save is refused (INV-22)", async () => {
    api({ "POST /api/dc": () => fail(409, "dc-number-taken", "DC 17 already exists in FY 2025-26.") });
    renderApp(`/dc/create?po=${PO_ID}`);
    await fill("17");
    fireEvent.change(screen.getByLabelText("Quantity of item 20"), { target: { value: "1" } });
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Save challan" }) as HTMLButtonElement).disabled).toBe(false),
    );
    save();
    expect((await screen.findByText("DC 17 already exists in FY 2025-26.")).closest("[role=alert]")).toBeTruthy();
    expect(screen.getByText("Already used")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a taken GC number is refused in place without marking the DC number", async () => {
    api({ "POST /api/dc": () => fail(409, "gc-number-taken", "GC 17 already exists in FY 2025-26.") });
    renderApp(`/dc/create?po=${PO_ID}`);
    await fill("17");
    fireEvent.change(screen.getByLabelText("Quantity of item 20"), { target: { value: "1" } });
    const saveDc = () => screen.getByRole("button", { name: "Save challan" }) as HTMLButtonElement;
    await waitFor(() => expect(saveDc().disabled).toBe(false));
    save();
    expect((await screen.findByText("GC 17 already exists in FY 2025-26.")).closest("[role=alert]")).toBeTruthy();
    expect(screen.queryByText("Already used")).toBeNull();
    fireEvent.change(screen.getByLabelText("GC No."), { target: { value: "17A" } });
    expect(saveDc().disabled).toBe(false);
  });

  it("a cleared GC number follows the DC number again, as it is saved (INV-26)", async () => {
    api();
    renderApp(`/dc/create?po=${PO_ID}`);
    await fill("17");
    fireEvent.change(screen.getByLabelText("GC No."), { target: { value: "" } });
    expect((screen.getByLabelText("GC No.") as HTMLInputElement).placeholder).toBe("17");
    expect(screen.getByText("Guarantee Certificate No. 17 Dt. 02/05/2025")).toBeTruthy();
  });

  it("asks for a quantity before saving", async () => {
    const calls = api();
    renderApp(`/dc/create?po=${PO_ID}`);
    await fill("18");
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Save challan" }) as HTMLButtonElement).disabled).toBe(false),
    );
    save();
    expect(screen.getByRole("alert").textContent).toBe("Type a quantity for at least one item.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  const HIT = {
    type: "po",
    id: PO_ID,
    number: "4100000101",
    financialYear: null,
    date: "2025-04-05",
    party: null,
    match: "4100000101",
    status: "Pending",
    hasFlags: false,
    qty: null,
    value: null,
    links: { dcs: [], invoices: [], srvs: [], po: null },
  };
  it.each(["2.5", "two", "1,200"])("packets typed as %s mark the cell and stop the save", async (packets) => {
    const calls = api();
    renderApp(`/dc/create?po=${PO_ID}`);
    await fill("17");
    fireEvent.change(screen.getByLabelText("Quantity of item 20"), { target: { value: "1" } });
    const cell = screen.getByLabelText("Packets of item 20");
    fireEvent.change(cell, { target: { value: packets } });
    expect(cell.getAttribute("aria-invalid")).toBe("true");
    save();
    expect(screen.getByRole("alert").textContent).toBe("Item 20: type packets as a whole number, or leave it empty.");
    await waitFor(() => expect(document.activeElement).toBe(cell));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.change(cell, { target: { value: " 2 " } });
    expect(cell.getAttribute("aria-invalid")).toBe("false");
  });

  it("links a PO picked from the search", async () => {
    const calls = api({ "GET /api/search": () => [HIT] });
    const { router } = renderApp("/dc/create");
    expect(await screen.findByText("Type the order number to begin.")).toBeTruthy();
    expect(screen.getByText("Type the order number above.")).toBeTruthy();
    const search = screen.getByRole("combobox", { name: "Type the order number" });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: "41000" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /4100000101/ }));
    await waitFor(() => expect(router.state.location.search).toEqual({ po: PO_ID }));
    expect(await screen.findByText("Synthetic part 20")).toBeTruthy();
    expect(calls.find((c) => c.path === "/api/search")?.query).toEqual({ q: "41000", types: "po" });
  });

  /** Finds the order by its number and picks it. */
  async function pickOrder() {
    const search = await screen.findByRole("combobox", { name: "Type the order number" });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: "41000" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /4100000101/ }));
    await screen.findByText("Synthetic part 20");
  }

  it("a pick whose reply comes after the sheet was left does nothing", async () => {
    let reply = () => {};
    const held = new Promise<void>((resolve) => (reply = resolve));
    const calls = api({
      "GET /api/search": () => [HIT],
      [`GET /api/dc/dispatchable/${PO_ID}`]: () => held.then(() => DISPATCHABLE),
    });
    const { router } = renderApp("/dc/create");
    const search = await screen.findByRole("combobox", { name: "Type the order number" });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: "41000" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /4100000101/ }));
    await waitFor(() => expect(calls.some((c) => c.path === `/api/dc/dispatchable/${PO_ID}`)).toBe(true));
    void router.navigate({ to: "/settings" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings"));
    reply();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(router.state.location.pathname).toBe("/settings");
  });

  it("keeps what was typed before the order was picked, fills the rest, and Back leaves in one step", async () => {
    let body: unknown;
    api({
      "GET /api/search": () => [HIT],
      "POST /api/dc": (call) => {
        body = call.body;
        return dc();
      },
    });
    const { router } = renderApp("/dc/create");
    await fill("17");
    fireEvent.change(screen.getByLabelText("Our Ref"), { target: { value: "MY-REF" } });
    fireEvent.change(screen.getByLabelText("GC No."), { target: { value: "17A" } });
    fireEvent.change(screen.getByLabelText("Note 1"), { target: { value: "Packed in two cases" } });
    const before = router.history.length;
    await pickOrder();
    const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
    expect(["Challan No.", "Date", "Our Ref", "GC No.", "Note 1", "Consignee"].map(value)).toEqual([
      "17",
      "02/05/2025",
      "MY-REF",
      "17A",
      "Packed in two cases",
      "Example Consignee",
    ]);
    expect(router.history).toHaveLength(before);
    fireEvent.change(screen.getByLabelText("Quantity of item 20"), { target: { value: "2" } });
    save();
    await waitFor(() =>
      expect(body).toMatchObject({
        number: "17",
        dcDate: "2025-05-02",
        gcNumber: "17A",
        ourRef: "MY-REF",
        consigneeName: "Example Consignee",
        remarks: "Packed in two cases",
        items: [{ poItemId: ITEM_B, dspQty: "2", packets: null }],
      }),
    );
  });

  it("starts in the order's yellow box, then goes to the challan number, and keeps the supplier's line", async () => {
    api({ "GET /api/search": () => [HIT] });
    renderApp("/dc/create");
    const box = await screen.findByRole("combobox", { name: "Type the order number" });
    expect(document.activeElement).toBe(box);
    expect(box.closest(".sheet-input")).toBeTruthy();
    const header = screen.getByRole("heading", { name: "DELIVERY CHALLAN" }).parentElement as HTMLElement;
    expect(header.children).toHaveLength(2);
    await pickOrder();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Challan No.")));
    expect(within(header).getByText("Example Supplier")).toBeTruthy();
    expect(header.children).toHaveLength(2);
  });

  it("starts in the challan number when the order is already known", async () => {
    api();
    renderApp(`/dc/create?po=${PO_ID}`);
    const number = await screen.findByLabelText("Challan No.");
    expect(document.activeElement).toBe(number);
  });

  it("an order that cannot be opened leaves the sheet as typed and says why", async () => {
    api({
      "GET /api/search": () => [HIT],
      [`GET /api/dc/dispatchable/${PO_ID}`]: () => fail(404, "not-found", "This order is not there any more."),
    });
    renderApp("/dc/create");
    await fill("17");
    const search = screen.getByRole("combobox", { name: "Type the order number" });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: "41000" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /4100000101/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("This order is not there any more.");
    expect((screen.getByLabelText("Challan No.") as HTMLInputElement).value).toBe("17");
  });

  const goHome = () => fireEvent.click(screen.getByRole("link", { name: "Home" }));

  it("leaving a half-typed challan asks first: Stay keeps it, Leave goes", async () => {
    api();
    const { router } = renderApp(`/dc/create?po=${PO_ID}`);
    fireEvent.change(await screen.findByLabelText("Lot No."), { target: { value: "5" } });
    goHome();
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    expect(
      within(dialog).getByText("This challan is not saved. If you leave now, what you typed is lost."),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Stay here" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe("/dc/create");
    expect((screen.getByLabelText("Lot No.") as HTMLInputElement).value).toBe("5");
    goHome();
    fireEvent.click(await screen.findByRole("button", { name: "Leave without saving" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("asks after typing before the order was picked, too", async () => {
    api({ "GET /api/search": () => [HIT] });
    renderApp("/dc/create");
    await fill("17");
    await pickOrder();
    goHome();
    expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeTruthy();
  });

  it("leaves without asking when only the order was picked and an empty note added", async () => {
    api({ "GET /api/search": () => [HIT] });
    const { router } = renderApp("/dc/create");
    await pickOrder();
    fireEvent.click(screen.getByRole("button", { name: "Add another note" }));
    goHome();
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("another order in the address starts another sheet", async () => {
    api({ "GET /api/search": () => [HIT] });
    const { router } = renderApp("/dc/create");
    await fill("17");
    await pickOrder();
    await router.navigate({ to: "/dc/create", ignoreBlocker: true });
    await screen.findByText("Type the order number to begin.");
    expect((screen.getByLabelText("Challan No.") as HTMLInputElement).value).toBe("");
  });

  it("says what is missing and goes to its cell", async () => {
    api();
    renderApp(`/dc/create?po=${PO_ID}`);
    await screen.findByLabelText("Challan No.");
    save();
    expect(screen.getByRole("alert").textContent).toBe("Type the challan number.");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Challan No.")));
  });

  it("saves at once after a missing number is typed, without waiting for the number check", async () => {
    api({ "POST /api/dc": () => dc() });
    const { router } = renderApp(`/dc/create?po=${PO_ID}`);
    fireEvent.change(await screen.findByLabelText("Quantity of item 10"), { target: { value: "1" } });
    save();
    expect(screen.getByRole("alert").textContent).toBe("Type the challan number.");
    fireEvent.change(screen.getByLabelText("Challan No."), { target: { value: "17" } });
    expect(screen.queryByText("Type the challan number.")).toBeNull();
    save();
    await waitFor(() => expect(router.state.location.pathname).toBe(`/dc/${DC_ID}`));
  });

  it("fills in everything left of every item", async () => {
    api();
    renderApp(`/dc/create?po=${PO_ID}`);
    fireEvent.click(await screen.findByRole("button", { name: "Send everything left" }));
    const typed = [10, 20].map((no) => (screen.getByLabelText(`Quantity of item ${no}`) as HTMLInputElement).value);
    expect(typed).toEqual(["6", "5"]);
  });

  it("moves between cells with Enter and the arrows, as in Excel", async () => {
    api();
    renderApp(`/dc/create?po=${PO_ID}`);
    const first = (await screen.findByLabelText("Quantity of item 10")) as HTMLInputElement;
    first.focus();
    const at = () => document.activeElement?.getAttribute("aria-label");
    const press = (key: string) => fireEvent.keyDown(document.activeElement as HTMLElement, { key });
    press("Enter");
    expect(at()).toBe("Quantity of item 20");
    press("ArrowRight");
    expect(at()).toBe("Packets of item 20");
    press("ArrowUp");
    expect(at()).toBe("Packets of item 10");
    press("ArrowLeft");
    expect(at()).toBe("Quantity of item 10");
  });

  it("pastes one formatted number copied from Excel, and reads a typed one with commas", async () => {
    api();
    renderApp(`/dc/create?po=${PO_ID}`);
    const cell = (await screen.findByLabelText("Quantity of item 10")) as HTMLInputElement;
    fireEvent.paste(cell, { clipboardData: { getData: () => "1,200\r\n" } });
    fireEvent.blur(cell);
    expect(cell.value).toBe("1200");
    fireEvent.change(cell, { target: { value: "2,500" } });
    fireEvent.blur(cell);
    expect(cell.value).toBe("2500");
  });

  it("pastes a block copied from Excel over the cells", async () => {
    api();
    renderApp(`/dc/create?po=${PO_ID}`);
    const first = await screen.findByLabelText("Quantity of item 10");
    fireEvent.paste(first, { clipboardData: { getData: () => "1,200\t3\r\n4\t1\r\n9\t9\r\n" } });
    const cells = ["Quantity of item 10", "Packets of item 10", "Quantity of item 20", "Packets of item 20"];
    expect(cells.map((label) => (screen.getByLabelText(label) as HTMLInputElement).value)).toEqual([
      "1200",
      "3",
      "4",
      "1",
    ]);
    expect(screen.getByText("Sending 1,204 in 2 of 2 items. Value ₹1,20,160.00")).toBeTruthy();
  });
});
