// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { type FakeApi, renderApp, reply, signedIn, stubApi } from "./app.tsx";
import { SUPPLIER } from "./wire-fixtures.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BUYER = {
  id: "01J0000000000000000000000B",
  unitName: "Example Unit",
  gstin: "TESTGSTIN0002",
  state: "Tamil Nadu",
  stateCode: "33",
};

function settingsApi(extra: FakeApi = {}, isDefaultPassword = false): FakeApi {
  return {
    ...signedIn(true, isDefaultPassword),
    "GET /api/supplier": SUPPLIER,
    "PUT /api/supplier": (body: unknown) => ({ id: SUPPLIER.id, ...(body as object) }),
    "GET /api/settings": { cgstPct: "9", sgstPct: "9", preferences: {} },
    "PUT /api/settings": (body: unknown) => body,
    "GET /api/buyers": [BUYER],
    "GET /api/settings/bhel-login": { username: "portal-user", passwordSaved: true },
    "GET /api/backups": [],
    ...extra,
  };
}

const save = () => screen.getByRole("button", { name: "Save" });
const reason = () => document.getElementById("save-reason")?.textContent;
const routes = (calls: Array<{ route: string }>) => calls.map((c) => c.route).filter((r) => !r.startsWith("GET"));

describe("settings save (SPEC-15 PR 3, INV-72)", () => {
  it("Save is disabled with its reason until something changes", async () => {
    stubApi(settingsApi());
    renderApp("/settings");
    expect(await screen.findByLabelText<HTMLInputElement>("Registered Entity Name")).toBeTruthy();
    await waitFor(() => expect(reason()).toBe("No changes to save"));
    expect((save() as HTMLButtonElement).disabled).toBe(true);
    expect(save().getAttribute("aria-describedby")).toBe("save-reason");
  });

  it("saves only the changed part, through Save, then is clean again", async () => {
    const calls = stubApi(settingsApi());
    renderApp("/settings");
    const name = await screen.findByLabelText("Registered Entity Name");
    await userEvent.type(name, " Ltd");
    await waitFor(() => expect(reason()).toBe(""));
    expect(routes(calls)).toEqual([]);
    await userEvent.click(save());
    await waitFor(() => expect(reason()).toBe("No changes to save"));
    expect(routes(calls)).toEqual(["PUT /api/supplier"]);
    expect(calls.find((c) => c.route === "PUT /api/supplier")?.body).toEqual({
      ...SUPPLIER,
      id: undefined,
      name: "Example Works Ltd",
    });
  });

  it("an invalid rate is shown at its field and Save says where to look", async () => {
    stubApi(settingsApi());
    renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "System Defaults" }));
    const cgst = await screen.findByLabelText("CGST %");
    await userEvent.clear(cgst);
    await userEvent.type(cgst, "x");
    expect(await screen.findByText('Not a decimal number: "x"')).toBeTruthy();
    expect(reason()).toBe("Fix the highlighted fields in System Defaults");
    expect((save() as HTMLButtonElement).disabled).toBe(true);
  });

  it("a GSTIN of the wrong shape is refused at its field (UI-SET-02)", async () => {
    const calls = stubApi(settingsApi());
    renderApp("/settings");
    await userEvent.type(await screen.findByLabelText("GSTIN (Tax ID)"), "BADGSTIN");
    expect(await screen.findByText("A GSTIN has 15 characters: the state code, the PAN, then 3 more.")).toBeTruthy();
    expect((save() as HTMLButtonElement).disabled).toBe(true);
    expect(routes(calls)).toEqual([]);
  });

  it("System Defaults offers no Base Currency (owner answer 18)", async () => {
    stubApi(settingsApi());
    renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "System Defaults" }));
    expect(await screen.findByText("Fiscal Year Cycle")).toBeTruthy();
    expect(screen.queryByText("Base Currency")).toBeNull();
  });

  it("switching sections keeps unsaved edits", async () => {
    stubApi(settingsApi());
    renderApp("/settings");
    await userEvent.type(await screen.findByLabelText("Phone Number"), "+91 90000 00000");
    await userEvent.click(screen.getByRole("button", { name: "System Defaults" }));
    await userEvent.click(screen.getByRole("button", { name: "Supplier Profile" }));
    expect(screen.getByLabelText<HTMLInputElement>("Phone Number").value).toBe("+91 90000 00000");
  });

  it("leaving with unsaved changes asks first: Stay keeps the page, Leave goes", async () => {
    stubApi(settingsApi());
    const { router } = renderApp("/settings");
    await userEvent.type(await screen.findByLabelText("Primary Email"), "a@example.com");
    await userEvent.click(screen.getByRole("link", { name: "Dashboard" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Unsaved changes")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Stay" }));
    expect(router.state.location.pathname).toBe("/settings");
    await userEvent.click(screen.getByRole("link", { name: "Dashboard" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("a clean page leaves without asking", async () => {
    stubApi(settingsApi());
    const { router } = renderApp("/settings");
    await screen.findByLabelText("Primary Email");
    await userEvent.click(screen.getByRole("link", { name: "Dashboard" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });
});

describe("system access (SPEC-15 PR 1 and 3, INV-80, INV-81)", () => {
  it("shows the legacy default-password notice while the default is in use, with no literal backticks", async () => {
    stubApi(settingsApi({}, true));
    renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "System Defaults" }));
    expect((await screen.findByRole("note")).textContent).toBe(
      "Default credentials admin/admin are still active. Change the password when convenient.",
    );
  });

  it("no notice once the password was changed", async () => {
    stubApi(settingsApi());
    renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "System Defaults" }));
    await screen.findByText("Access Control");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("change password: mismatched entries are refused in place; a change returns to the login", async () => {
    // The API ends every session on a change, this one included.
    let authenticated = true;
    const calls = stubApi(
      settingsApi({
        "GET /api/auth/session": () => ({ authenticated, isDefaultPassword: false }),
        "POST /api/auth/change-password": () => ((authenticated = false), { ok: true }),
      }),
    );
    const { router } = renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "System Defaults" }));
    await userEvent.type(screen.getAllByLabelText("Current Password")[0]!, "old");
    await userEvent.type(screen.getByLabelText("New Password"), "new");
    await userEvent.type(screen.getByLabelText("Confirm New Password"), "other");
    await userEvent.click(screen.getByRole("button", { name: "Change Password" }));
    expect(await screen.findByText("The two new passwords do not match.")).toBeTruthy();
    expect(routes(calls)).toEqual([]);
    await userEvent.clear(screen.getByLabelText("Confirm New Password"));
    await userEvent.type(screen.getByLabelText("Confirm New Password"), "new");
    await userEvent.click(screen.getByRole("button", { name: "Change Password" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/auth/login"));
    expect(calls.find((c) => c.route === "POST /api/auth/change-password")?.body).toEqual({
      currentPassword: "old",
      newPassword: "new",
      confirmPassword: "new",
    });
  });

  it("a reset with unsaved profile edits sends the phrase alone and goes to the login without the prompt", async () => {
    let authenticated = true;
    const calls = stubApi(
      settingsApi({
        "GET /api/auth/session": () => ({ authenticated, isDefaultPassword: false }),
        "POST /api/auth/reset-defaults": () => ((authenticated = false), { ok: true }),
      }),
    );
    const { router } = renderApp("/settings");
    await userEvent.type(await screen.findByLabelText("Primary Email"), "a@example.com");
    await userEvent.click(screen.getByRole("button", { name: "System Defaults" }));
    await userEvent.type(screen.getByLabelText("Confirmation Phrase"), "RESET TO DEFAULTS");
    await userEvent.click(screen.getByRole("button", { name: "Reset to Defaults" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/auth/login"));
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(calls.filter((c) => c.route === "POST /api/auth/reset-defaults").map((c) => c.body)).toEqual([
      { confirmation: "RESET TO DEFAULTS" },
    ]);
  });

  it("Change saves the BHEL username and password; the password shows only as saved and never stays in the page", async () => {
    let login = { username: null as string | null, passwordSaved: false };
    const calls = stubApi(
      settingsApi({
        "GET /api/settings/bhel-login": () => login,
        "PUT /api/settings/bhel-login": (body: unknown) =>
          (login = { username: (body as { username: string }).username, passwordSaved: true }),
        "DELETE /api/settings/bhel-login": () => (login = { username: null, passwordSaved: false }),
      }),
    );
    const save = async () => {
      const form = screen.getByLabelText("BHEL Username").closest("form") as HTMLElement;
      await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    };
    renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "System Defaults" }));
    expect(await screen.findByText("Not saved")).toBeTruthy();
    expect(screen.getByText("Not set")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    await save();
    expect(await screen.findByText("Enter the BHEL username.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("BHEL Username"), "portal-user");
    await save();
    expect(await screen.findByText("Enter the BHEL password.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("BHEL Password"), "portal-secret");
    await save();
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(screen.getByText("portal-user")).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("portal-secret");

    // A blank password keeps the saved one.
    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByLabelText<HTMLInputElement>("BHEL Password").value).toBe("");
    await userEvent.type(screen.getByLabelText("BHEL Username"), "-2");
    await save();
    expect(await screen.findByText("portal-user-2")).toBeTruthy();
    expect(calls.filter((c) => c.route === "PUT /api/settings/bhel-login").map((c) => c.body)).toEqual([
      { username: "portal-user", password: "portal-secret" },
      { username: "portal-user-2" },
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByText("Not saved")).toBeTruthy();
    expect(screen.getByText("Not set")).toBeTruthy();
  });
});

describe("the stored BHEL login in Settings", () => {
  it("Change waits while Clear runs, so a new form is never closed by it", async () => {
    let cleared: (value: unknown) => void = () => undefined;
    stubApi(settingsApi({ "DELETE /api/settings/bhel-login": () => new Promise((resolve) => (cleared = resolve)) }));
    renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "System Defaults" }));
    expect(await screen.findByText("portal-user")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    const change = screen.getByRole("button", { name: "Change" });
    await waitFor(() => expect(change.hasAttribute("disabled")).toBe(true));
    cleared({ username: null, passwordSaved: false });
    expect(await screen.findByText("Not set")).toBeTruthy();
    expect(change.hasAttribute("disabled")).toBe(false);
  });

  it("a failed read says so and can be tried again", async () => {
    let reads = 0;
    stubApi(
      settingsApi({
        "GET /api/settings/bhel-login": () =>
          ++reads === 1
            ? reply(500, { code: "internal", message: "Something went wrong." })
            : { username: "portal-user", passwordSaved: true },
      }),
    );
    renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "System Defaults" }));
    expect(await screen.findByText("The saved BHEL login could not be read.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("portal-user")).toBeTruthy();
  });
});

describe("buyer management (SPEC-15 PR 3)", () => {
  it("lists buyers; adds one with its own Save; name and GSTIN are required", async () => {
    const calls = stubApi(
      settingsApi({
        "POST /api/buyers": (body: unknown) => ({ id: "01J0000000000000000000000C", ...(body as object) }),
      }),
    );
    renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Buyer Management" }));
    expect(await screen.findByText("Example Unit")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add Buyer" }));
    const editor = screen.getByText("New Buyer Profile").closest("form") as HTMLElement;
    await userEvent.click(within(editor).getByRole("button", { name: "Save" }));
    expect(await within(editor).findAllByText("Name and GSTIN are required")).toHaveLength(2);
    await userEvent.type(within(editor).getByLabelText("Buyer Name"), "Second Unit");
    await userEvent.type(within(editor).getByLabelText("Buyer GSTIN"), "TESTGSTIN0003");
    await userEvent.click(within(editor).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Second Unit")).toBeTruthy();
    expect(calls.find((c) => c.route === "POST /api/buyers")?.body).toEqual({
      unitName: "Second Unit",
      gstin: "TESTGSTIN0003",
      state: null,
      stateCode: null,
    });
  });

  it("deletes a buyer after the confirmation", async () => {
    const calls = stubApi(settingsApi({ [`DELETE /api/buyers/${BUYER.id}`]: { ok: true } }));
    renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Buyer Management" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete buyer" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Are you sure you want to delete this buyer?")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Example Unit")).toBeNull());
    expect(routes(calls)).toEqual([`DELETE /api/buyers/${BUYER.id}`]);
  });
});
