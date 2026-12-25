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
    // Not answered, so its words stay out of the other sections' tests.
    "GET /api/assistant": () => new Promise(() => {}),
    "GET /api/backups": [],
    ...extra,
  };
}

const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
/** Opens a section by its button; the button and the section have the same words. */
const openSection = press;
const save = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
const reason = () => document.getElementById("save-reason")?.textContent;
const routes = (calls: Array<{ route: string }>) => calls.map((c) => c.route).filter((r) => !r.startsWith("GET"));

describe("settings save (SPEC-15 PR 3, INV-72)", () => {
  it("shows one section at a time, each with what it is for", async () => {
    stubApi(settingsApi());
    renderApp("/settings");
    const shown = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(await screen.findByText("Printed on every challan and invoice.")).toBeTruthy();
    const sections = within(screen.getByRole("group", { name: "Settings sections" })).getAllByRole("button");
    expect(sections.map((button) => button.textContent)).toEqual([
      "Your company",
      "BHEL login",
      "Assistant",
      "Buyers",
      "Tax and defaults",
      "Backup",
      "Password",
    ]);
    for (const button of sections) {
      await userEvent.click(button);
      expect(shown()).toEqual([button.textContent]);
    }
  });

  it("Save is disabled with its reason until something changes", async () => {
    stubApi(settingsApi());
    renderApp("/settings");
    expect(await screen.findByLabelText<HTMLInputElement>("Company name")).toBeTruthy();
    await waitFor(() => expect(reason()).toBe("No changes to save"));
    expect(save().disabled).toBe(true);
    expect(save().getAttribute("aria-describedby")).toBe("save-reason");
  });

  it("saves only the changed part, through Save, then is clean again", async () => {
    const calls = stubApi(settingsApi());
    renderApp("/settings");
    const name = await screen.findByLabelText("Company name");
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
    await openSection("Tax and defaults");
    const cgst = await screen.findByLabelText("CGST %");
    await userEvent.clear(cgst);
    await userEvent.type(cgst, "x");
    expect(await screen.findByText("Type a number, like 9 or 2.5")).toBeTruthy();
    expect(reason()).toBe("Correct the red fields in Tax and defaults");
    expect(save().disabled).toBe(true);
  });

  it("a GSTIN of the wrong shape is refused at its field (UI-SET-02)", async () => {
    const calls = stubApi(settingsApi());
    renderApp("/settings");
    await userEvent.type(await screen.findByLabelText("GSTIN"), "BADGSTIN");
    expect(await screen.findByText("A GSTIN has 15 characters: the state code, the PAN, then 3 more.")).toBeTruthy();
    expect(save().disabled).toBe(true);
    expect(routes(calls)).toEqual([]);
  });

  it("Tax and defaults offers no currency (owner answer 18)", async () => {
    stubApi(settingsApi());
    renderApp("/settings");
    await openSection("Tax and defaults");
    expect(await screen.findByText("Financial year")).toBeTruthy();
    expect(screen.queryByText(/currency/i)).toBeNull();
  });

  it("switching sections keeps unsaved edits", async () => {
    stubApi(settingsApi());
    renderApp("/settings");
    await userEvent.type(await screen.findByLabelText("Phone"), "+91 90000 00000");
    await openSection("Tax and defaults");
    await openSection("Your company");
    expect(screen.getByLabelText<HTMLInputElement>("Phone").value).toBe("+91 90000 00000");
  });

  it("leaving with unsaved changes asks first: Stay keeps the page, Leave goes", async () => {
    stubApi(settingsApi());
    const { router } = renderApp("/settings");
    await userEvent.type(await screen.findByLabelText("Email"), "a@example.com");
    await userEvent.click(screen.getByRole("link", { name: "Home" }));
    await screen.findByRole("dialog", { name: "Leave without saving?" });
    await press("Stay here");
    expect(router.state.location.pathname).toBe("/settings");
    await userEvent.click(screen.getByRole("link", { name: "Home" }));
    await press("Leave without saving");
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("a clean page leaves without asking", async () => {
    stubApi(settingsApi());
    const { router } = renderApp("/settings");
    await screen.findByLabelText("Email");
    await userEvent.click(screen.getByRole("link", { name: "Home" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });
});

describe("password (SPEC-15 PR 1 and 3, INV-80)", () => {
  it("says the first password is still in use while it is", async () => {
    stubApi(settingsApi({}, true));
    renderApp("/settings");
    await openSection("Password");
    expect((await screen.findByRole("note")).textContent).toBe(
      "Your password is still the first one, admin. Change it when you like.",
    );
  });

  it("no note once the password was changed", async () => {
    stubApi(settingsApi());
    renderApp("/settings");
    await openSection("Password");
    await screen.findByRole("heading", { name: "Change your password" });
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
    await openSection("Password");
    await userEvent.type(screen.getByLabelText("Password you use now"), "old");
    await userEvent.type(screen.getByLabelText("New password"), "new");
    await userEvent.type(screen.getByLabelText("New password again"), "other");
    await press("Change password");
    expect(await screen.findByText("The two new passwords are not the same.")).toBeTruthy();
    expect(routes(calls)).toEqual([]);
    await userEvent.clear(screen.getByLabelText("New password again"));
    await userEvent.type(screen.getByLabelText("New password again"), "new");
    await press("Change password");
    await waitFor(() => expect(router.state.location.pathname).toBe("/auth/login"));
    expect(calls.find((c) => c.route === "POST /api/auth/change-password")?.body).toEqual({
      currentPassword: "old",
      newPassword: "new",
      confirmPassword: "new",
    });
  });

  it("a reset with unsaved company edits sends the phrase alone and goes to the login without the prompt", async () => {
    let authenticated = true;
    const calls = stubApi(
      settingsApi({
        "GET /api/auth/session": () => ({ authenticated, isDefaultPassword: false }),
        "POST /api/auth/reset-defaults": () => ((authenticated = false), { ok: true }),
      }),
    );
    const { router } = renderApp("/settings");
    await userEvent.type(await screen.findByLabelText("Email"), "a@example.com");
    await openSection("Password");
    await userEvent.type(screen.getByLabelText("Type RESET TO DEFAULTS"), "RESET TO DEFAULTS");
    await press("Use the first password");
    await waitFor(() => expect(router.state.location.pathname).toBe("/auth/login"));
    expect(screen.queryByText("Leave without saving?")).toBeNull();
    expect(calls.filter((c) => c.route === "POST /api/auth/reset-defaults").map((c) => c.body)).toEqual([
      { confirmation: "RESET TO DEFAULTS" },
    ]);
  });
});

describe("BHEL login (SPEC-15 PR 3, A-28, INV-81)", () => {
  const username = () => screen.getByLabelText<HTMLInputElement>("BHEL username");
  const password = () => screen.getByLabelText<HTMLInputElement>("BHEL password");
  /** The text a screen reader gives with the field. */
  const described = (input: HTMLElement) =>
    document.getElementById(input.getAttribute("aria-describedby") ?? "")?.textContent;

  it("Change saves the username and password; the password shows only as saved and never stays in the page", async () => {
    let login = { username: null as string | null, passwordSaved: false };
    const calls = stubApi(
      settingsApi({
        "GET /api/settings/bhel-login": () => login,
        "PUT /api/settings/bhel-login": (body: unknown) =>
          (login = { username: (body as { username: string }).username, passwordSaved: true }),
        "DELETE /api/settings/bhel-login": () => (login = { username: null, passwordSaved: false }),
      }),
    );
    renderApp("/settings");
    await openSection("BHEL login");
    expect(await screen.findByText("Not saved")).toBeTruthy();
    expect(screen.getByText("Not set")).toBeTruthy();
    await press("Change");
    expect(described(password())).toBe("No password saved yet. You type it only once.");
    await press("Save BHEL login");
    expect(await screen.findByText("Enter the BHEL username.")).toBeTruthy();
    await userEvent.type(username(), "portal-user");
    await press("Save BHEL login");
    expect(await screen.findByText("Enter the BHEL password.")).toBeTruthy();
    await userEvent.type(password(), "portal-secret");
    await press("Save BHEL login");
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(screen.getByText("portal-user")).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("portal-secret");

    // A blank password keeps the saved one, and the field says so.
    await press("Change");
    expect(password().value).toBe("");
    expect(described(password())).toBe("Password saved. Leave this empty to keep it.");
    await userEvent.type(username(), "-2");
    await press("Save BHEL login");
    expect(await screen.findByText("portal-user-2")).toBeTruthy();
    expect(calls.filter((c) => c.route === "PUT /api/settings/bhel-login").map((c) => c.body)).toEqual([
      { username: "portal-user", password: "portal-secret" },
      { username: "portal-user-2" },
    ]);
    await press("Delete");
    expect(await screen.findByText("Not saved")).toBeTruthy();
    expect(screen.getByText("Not set")).toBeTruthy();
  });

  it("Change waits while Delete runs, so its end cannot close a form just opened", async () => {
    let finish: (value: unknown) => void = () => {};
    stubApi(settingsApi({ "DELETE /api/settings/bhel-login": () => new Promise((resolve) => (finish = resolve)) }));
    renderApp("/settings");
    await openSection("BHEL login");
    await screen.findByText("portal-user");
    await press("Delete");
    const change = () => screen.getByRole<HTMLButtonElement>("button", { name: "Change" });
    await waitFor(() => expect(change().disabled).toBe(true));
    finish({ username: null, passwordSaved: false });
    await waitFor(() => expect(change().disabled).toBe(false));
    expect(screen.getByText("Not set")).toBeTruthy();
  });

  it("a login that cannot be read says so, and Try again reads it", async () => {
    let answer: unknown = reply(500, { code: "internal", message: "Something went wrong." });
    stubApi(settingsApi({ "GET /api/settings/bhel-login": () => answer }));
    renderApp("/settings");
    await openSection("BHEL login");
    expect(await screen.findByText("Your saved BHEL login could not be read. Try again.")).toBeTruthy();
    answer = { username: "portal-user", passwordSaved: true };
    await press("Try again");
    expect(await screen.findByText("portal-user")).toBeTruthy();
    expect(screen.queryByText("Your saved BHEL login could not be read. Try again.")).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Change" }).disabled).toBe(false);
  });
});

describe("buyers (SPEC-15 PR 3)", () => {
  it("lists buyers; adds one with its own Save; name and GSTIN are required", async () => {
    const calls = stubApi(
      settingsApi({
        "POST /api/buyers": (body: unknown) => ({ id: "01J0000000000000000000000C", ...(body as object) }),
      }),
    );
    renderApp("/settings");
    await openSection("Buyers");
    expect(await screen.findByText("Example Unit")).toBeTruthy();
    await press("Add buyer");
    const editor = within(await screen.findByRole("dialog", { name: "Add buyer" }));
    await press("Save buyer");
    expect(await editor.findByText("Type the buyer's name.")).toBeTruthy();
    expect(editor.getByText("Type the buyer's GSTIN.")).toBeTruthy();
    expect(routes(calls)).toEqual([]);
    await userEvent.type(editor.getByLabelText("Buyer name"), "Second Unit");
    await userEvent.type(editor.getByLabelText("Buyer GSTIN"), "TESTGSTIN0003");
    await press("Save buyer");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(screen.getByRole("list", { name: "Buyers" })).getByText("Second Unit")).toBeTruthy();
    expect(calls.find((c) => c.route === "POST /api/buyers")?.body).toEqual({
      unitName: "Second Unit",
      gstin: "TESTGSTIN0003",
      state: null,
      stateCode: null,
    });
  });

  it("changes a buyer: the dialog opens with its details and keeps its state code", async () => {
    const calls = stubApi(
      settingsApi({ [`PUT /api/buyers/${BUYER.id}`]: (body: unknown) => ({ id: BUYER.id, ...(body as object) }) }),
    );
    renderApp("/settings");
    await openSection("Buyers");
    await press("Change");
    const editor = within(await screen.findByRole("dialog", { name: "Change buyer" }));
    expect(editor.getByLabelText<HTMLInputElement>("Buyer GSTIN").value).toBe("TESTGSTIN0002");
    await userEvent.type(editor.getByLabelText("Buyer name"), " Two");
    await press("Save buyer");
    await waitFor(() =>
      expect(calls.find((c) => c.route === `PUT /api/buyers/${BUYER.id}`)?.body).toEqual({
        unitName: "Example Unit Two",
        gstin: "TESTGSTIN0002",
        state: "Tamil Nadu",
        stateCode: "33",
      }),
    );
  });

  it("deletes a buyer after the confirmation", async () => {
    const calls = stubApi(settingsApi({ [`DELETE /api/buyers/${BUYER.id}`]: { ok: true } }));
    renderApp("/settings");
    await openSection("Buyers");
    await press("Delete");
    await screen.findByRole("dialog", { name: "Delete Example Unit?" });
    expect(routes(calls)).toEqual([]);
    await press("Delete buyer");
    await waitFor(() => expect(screen.queryByRole("list", { name: "Buyers" })).toBeNull());
    expect(routes(calls)).toEqual([`DELETE /api/buyers/${BUYER.id}`]);
  });
});

describe("the assistant's keys (A-30, INV-81)", () => {
  const PATH = "PUT /api/assistant/keys";
  const ONE_SAVED = { "GET /api/assistant": { claudeKeySaved: true, groqKeySaved: false } };

  it("saves only the key that was typed, and never shows it again", async () => {
    const calls = stubApi(settingsApi({ ...ONE_SAVED, [PATH]: { claudeKeySaved: true, groqKeySaved: true } }));
    renderApp("/settings");
    await openSection("Assistant");
    const section = within(screen.getByRole("region", { name: "Assistant" }));
    expect(await section.findByText("Not saved")).toBeTruthy();
    await userEvent.click(section.getByRole("button", { name: "Change" }));
    expect(document.activeElement).toBe(section.getByLabelText("Claude key"));
    expect(section.getByLabelText<HTMLInputElement>("Groq key").type).toBe("password");
    await userEvent.type(section.getByLabelText("Groq key"), "test-key-1");
    await userEvent.click(section.getByRole("button", { name: "Save keys" }));
    await waitFor(() => expect(section.getAllByText("Saved")).toHaveLength(2));
    expect(calls.find((c) => c.route === PATH)?.body).toEqual({ groqKey: "test-key-1" });
    await userEvent.click(section.getByRole("button", { name: "Change" }));
    expect(section.getByLabelText<HTMLInputElement>("Groq key").value).toBe("");
  });

  it("asks for a key that was copied with a stray character to be copied again, and sends nothing", async () => {
    const calls = stubApi(settingsApi(ONE_SAVED));
    renderApp("/settings");
    await openSection("Assistant");
    const section = within(screen.getByRole("region", { name: "Assistant" }));
    await userEvent.click(section.getByRole("button", { name: "Change" }));
    await userEvent.type(section.getByLabelText("Claude key"), "\u201ctest-key-2\u201d");
    await userEvent.click(section.getByRole("button", { name: "Save keys" }));
    expect(await section.findByText(/not copied correctly/)).toBeTruthy();
    expect(calls.some((c) => c.route === PATH)).toBe(false);
  });

  it("says why a key was not saved and keeps the form open", async () => {
    stubApi(settingsApi({ ...ONE_SAVED, [PATH]: reply(500, { code: "internal", message: "Something went wrong." }) }));
    renderApp("/settings");
    await openSection("Assistant");
    const section = within(screen.getByRole("region", { name: "Assistant" }));
    await userEvent.click(section.getByRole("button", { name: "Change" }));
    await userEvent.type(section.getByLabelText("Claude key"), "test-key-2");
    await userEvent.click(section.getByRole("button", { name: "Save keys" }));
    expect((await section.findByRole("alert")).textContent).toBe("Something went wrong.");
    expect(section.getByLabelText<HTMLInputElement>("Claude key").value).toBe("test-key-2");
  });
});
