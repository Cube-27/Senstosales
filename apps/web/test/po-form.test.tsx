// @vitest-environment jsdom
import type { IsoDate, Qty } from "@senstosales/domain";
import { routes } from "@senstosales/schemas";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  emptyForm,
  formBody,
  formError,
  formFromDetail,
  newItem,
  nextItemNo,
  usedItems,
} from "../src/components/modules/po/po-form.ts";
import { renderApp, stubApi } from "./screens.tsx";
import { detail, item, ITEM_B, po, PO_ID } from "./po-fixtures.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DATE = "2025-03-01" as IsoDate;
const filled = (over: Partial<ReturnType<typeof newItem>> = {}) => ({
  ...newItem([]),
  description: "Valve",
  materialCode: "SYN1",
  unit: "NOS",
  ordQty: 2000 as Qty,
  rate: "848.75",
  ...over,
});

describe("the manual PO form's checks", () => {
  it.each([
    ["no PO number", { ...emptyForm(DATE), items: [filled()] }, { message: "Type the PO number.", field: "poNumber" }],
    [
      "no PO date",
      { ...emptyForm(""), poNumber: "4100000999", items: [filled()] },
      { message: "Type the PO date.", field: "poDate" },
    ],
    [
      "an item without a rate",
      { ...emptyForm(DATE), poNumber: "4100000999", items: [filled(), filled({ poItemNo: 20, rate: "" })] },
      { message: "Item 20: type the rate.", field: "items.1.rate" },
    ],
    [
      "an item without a quantity, below an empty row",
      {
        ...emptyForm(DATE),
        poNumber: "4100000999",
        items: [newItem([]), filled({ poItemNo: 20, ordQty: 0 as Qty })],
      },
      { message: "Item 20: type the quantity.", field: "items.1.ordQty" },
    ],
    [
      "no items",
      { ...emptyForm(DATE), poNumber: "4100000999" },
      { message: "Type at least one item.", field: "items.0.description" },
    ],
    ["a complete form", { ...emptyForm(DATE), poNumber: "4100000999", items: [filled()] }, null],
  ])("%s", (_, values, expected) => {
    expect(formError(values)).toEqual(expected);
  });

  it("leaves out the rows nothing was typed in, but never a stored item whose cells were cleared", () => {
    const cleared = newItem([]);
    const items = [cleared, filled({ poItemNo: 20 })];
    expect(usedItems(items).map((i) => i.poItemNo)).toEqual([20]);
    expect(usedItems(items, [10]).map((i) => i.poItemNo)).toEqual([10, 20]);
    expect(formError({ ...emptyForm(DATE), poNumber: "4100000999", items }, [10])).toEqual({
      message: "Item 10: type the description.",
      field: "items.0.description",
    });
  });

  it("numbers new items on the BHEL pattern", () => {
    expect([nextItemNo([]), nextItemNo([{ poItemNo: 10 }, { poItemNo: 30 }])]).toEqual([10, 40]);
  });

  it("numbers a new item above every item the PO ever stored, removed or cancelled ones included", () => {
    // Item 30 was removed from the form, item 40 is cancelled on the PO.
    expect(nextItemNo([{ poItemNo: 10 }, { poItemNo: 20 }], [10, 20, 30, 40])).toBe(50);
  });

  it("leaves cancelled items out of an edit, so saving does not restore them (INV-48, INV-63)", () => {
    const stored = routes["po.detail"].response.parse(
      detail({
        items: [
          item(),
          item({ id: ITEM_B, poItemNo: 20, cancelledAt: "2025-01-10T00:00:00.000Z", status: "Cancelled" }),
        ],
      }),
    );
    const values = formFromDetail(stored);
    expect(formBody(values).items.map((i) => i.poItemNo)).toEqual([10]);
  });
});

describe("formBody", () => {
  it("sends the GEMC rate as typed, GST-inclusive, for the API to derive the net (INV-20)", () => {
    const values = {
      ...emptyForm(DATE),
      poNumber: " 4100000999 ",
      gemcNumber: "GEMC-1",
      gemcDate: "2025-02-10" as IsoDate,
      raw: { ...emptyForm(DATE).raw, supplierCode: "900101", rcNo: "RC/9" },
      items: [filled()],
    };
    expect(formBody(values)).toEqual({
      poNumber: "4100000999",
      poDate: DATE,
      enquiry: null,
      quotation: null,
      orderType: null,
      gemcNumber: "GEMC-1",
      remarks: null,
      rawHeader: { "SUPP CODE": "900101", "RC NO": "RC/9", "GEMC DATE": "10/02/2025" },
      items: [
        {
          poItemNo: 10,
          materialCode: "SYN1",
          description: "Valve",
          drawingNo: null,
          unit: "NOS",
          ordQty: 2000,
          rateSource: 84875000,
          lots: [],
        },
      ],
    });
  });

  it("keeps the stored PO's enquiry and the page labels the form does not show", () => {
    const values = {
      ...emptyForm(DATE),
      poNumber: "4100000999",
      raw: { ...emptyForm(DATE).raw, supplierCode: "900102" },
    };
    const body = formBody(values, { enquiry: "ENQ-1", rawHeader: { "SUPP CODE:": "900101", "PO STATUS": "A" } });
    expect([body.enquiry, body.rawHeader]).toEqual(["ENQ-1", { "PO STATUS": "A", "SUPP CODE": "900102" }]);
  });
});

describe("/po/create (SPEC-16 PR 3)", () => {
  it("creates a PO without a pop-up, leaves the empty rows out and opens it", async () => {
    const calls = stubApi({
      "POST /api/po": () => po({ isGemc: true, gemcNumber: "GEMC-1" }),
      [`GET /api/po/${PO_ID}`]: () =>
        detail({ po: po({ isGemc: true }), items: [item({ rateSource: "848.75", rate: "719.27966" })] }),
    });
    const { router } = renderApp("/po/create");
    fireEvent.change(await screen.findByLabelText("PO No."), { target: { value: "4100000101" } });
    fireEvent.change(screen.getByLabelText("GEMC No"), { target: { value: "GEMC-1" } });
    fireEvent.change(screen.getByLabelText("Description of item 10"), { target: { value: "Synthetic valve body" } });
    fireEvent.change(screen.getByLabelText("Material code of item 10"), { target: { value: "SYN100010" } });
    fireEvent.change(screen.getByLabelText("Unit of item 10"), { target: { value: "NOS" } });
    fireEvent.change(screen.getByLabelText("Quantity of item 10"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Rate of item 10"), { target: { value: "848.75" } });
    expect(screen.getByText("Order for 1 item. Total ₹8,487.50000")).toBeTruthy();
    expect(screen.getByText(/type each rate with GST included/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save order" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/po/${PO_ID}`));
    const sent = calls.find((c) => c.method === "POST")?.body as {
      gemcNumber: string;
      items: { rateSource: string }[];
    };
    expect([sent.gemcNumber, sent.items.map((i) => i.rateSource)]).toEqual(["GEMC-1", ["848.75"]]);
    // The PO page shows the net rate the API stored.
    const rates = await screen.findByRole("region", { name: "Rates and due dates" });
    expect(within(rates).getByText("719.27966")).toBeTruthy();
  });

  it("asks for rates with GST when only the remarks say that GST is in them (INV-19)", async () => {
    stubApi({});
    renderApp("/po/create");
    const remarks = await screen.findByLabelText("Remarks");
    fireEvent.change(remarks, { target: { value: "ALL RATES ARE INCLUSIVE OF GST" } });
    expect(screen.getByText(/type each rate with GST included/)).toBeTruthy();
    fireEvent.change(remarks, { target: { value: "PO RATE IS NOT INCLUSIVE OF GST" } });
    expect(screen.queryByText(/type each rate with GST included/)).toBeNull();
  });

  it("says what an item is missing, goes to its cell and sends nothing", async () => {
    const calls = stubApi({});
    renderApp("/po/create");
    fireEvent.change(await screen.findByLabelText("PO No."), { target: { value: "4100000101" } });
    fireEvent.change(screen.getByLabelText("Description of item 20"), { target: { value: "Synthetic flange" } });
    fireEvent.click(screen.getByRole("button", { name: "Save order" }));
    expect(screen.getByRole("alert").textContent).toBe("Item 20: type the material code.");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Material code of item 20")));
    expect(calls).toEqual([]);
  });

  it("pastes more items from Excel than there are rows, adding the rows, and moves with Enter", async () => {
    stubApi({});
    renderApp("/po/create");
    const first = await screen.findByLabelText("Description of item 20");
    const lines = [1, 2, 3, 4, 5, 6].map((n) => `Synthetic part ${n}\tSYN${n}\tNOS\t${n}\t1,000.50`);
    fireEvent.paste(first, { clipboardData: { getData: () => `${lines.join("\r\n")}\r\n` } });
    const row = (no: number) =>
      ["Description", "Material code", "Unit", "Quantity", "Rate"].map(
        (c) => (screen.getByLabelText(`${c} of item ${no}`) as HTMLInputElement).value,
      );
    expect(row(10)).toEqual(["", "", "", "", ""]);
    expect(row(20)).toEqual(["Synthetic part 1", "SYN1", "NOS", "1", "1000.50"]);
    expect(row(70)).toEqual(["Synthetic part 6", "SYN6", "NOS", "6", "1000.50"]);
    expect(screen.queryByLabelText("Description of item 80")).toBeNull();
    // 21 × 1000.50.
    expect(await screen.findByText("Order for 6 items. Total ₹21,010.50")).toBeTruthy();
    const qty = screen.getByLabelText("Quantity of item 20");
    qty.focus();
    fireEvent.keyDown(qty, { key: "Enter" });
    expect(document.activeElement).toBe(screen.getByLabelText("Quantity of item 30"));
  });

  it("keeps an Excel cell holding a line break, a tab or quotes in one cell", async () => {
    stubApi({});
    renderApp("/po/create");
    const first = await screen.findByLabelText("Description of item 20");
    const text = `"Synthetic part\n2"" long"\tSYN1\tNOS\t1\t10\r\n"M8" bolt\tSYN2\tNOS\t2\t20\r\n"A\tB"\tSYN3\tNOS\t3\t30\r\n`;
    fireEvent.paste(first, { clipboardData: { getData: () => text } });
    const row = (no: number) =>
      ["Description", "Material code", "Quantity"].map(
        (c) => (screen.getByLabelText(`${c} of item ${no}`) as HTMLInputElement).value,
      );
    expect(row(20)).toEqual(['Synthetic part 2" long', "SYN1", "1"]);
    expect(row(30)).toEqual(['"M8" bolt', "SYN2", "2"]);
    expect(row(40)).toEqual(["A B", "SYN3", "3"]);
    expect(row(50)).toEqual(["", "", ""]);
  });

  it("adds and removes items", async () => {
    stubApi({});
    renderApp("/po/create");
    await screen.findByLabelText("Description of item 50");
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(await screen.findByLabelText("Description of item 60")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove item 20" }));
    expect(screen.queryByLabelText("Description of item 20")).toBeNull();
  });

  it("leaving asks only once something is typed, not for rows left empty", async () => {
    stubApi({ "GET /api/po": () => ({ items: [], total: 0 }) });
    const { router } = renderApp("/po/create");
    const goTo = () => fireEvent.click(screen.getByRole("link", { name: "Purchase orders" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add item" }));
    goTo();
    await waitFor(() => expect(router.state.location.pathname).toBe("/po"));
    await router.navigate({ to: "/po/create" });
    fireEvent.change(await screen.findByLabelText("Description of item 20"), { target: { value: "Synthetic flange" } });
    goTo();
    expect(await screen.findByText("This order is not saved. If you leave now, what you typed is lost.")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/po/create");
  });

  it("edits a stored PO: the form opens filled and saves with the version it read", async () => {
    const calls = stubApi({
      [`GET /api/po/${PO_ID}`]: () => detail({ items: [item()] }),
      [`PUT /api/po/${PO_ID}`]: () => po({ version: 2 }),
    });
    const { router } = renderApp(`/po/create?id=${PO_ID}`);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Change purchase order");
    expect((screen.getByLabelText("Supplier Code") as HTMLInputElement).value).toBe("900101");
    fireEvent.change(screen.getByLabelText("Quantity of item 10"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Save order" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/po/${PO_ID}`));
    const sent = calls.find((c) => c.method === "PUT")?.body as {
      version: number;
      enquiry: string;
      items: { ordQty: string; rateSource: string; lots: unknown[] }[];
    };
    expect([
      sent.version,
      sent.enquiry,
      sent.items[0]?.ordQty,
      sent.items[0]?.rateSource,
      sent.items[0]?.lots.length,
    ]).toEqual([1, "ENQ-1", "12", "100", 1]);
  });
});
