// @vitest-environment jsdom
// SPEC-19 PR 5: Get from BHEL over a fake API. The login, the captcha (asked again in place when wrong), the OTP, the
// choice sent with the session, and the login over once the job ends (D-0379); a refused start shows its plain message.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { type FakeApi, renderApp, reply, signedIn, stubApi } from "./app.tsx";
import { job } from "./wire-fixtures.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SESSION = "01J00000000000000000000SES";
const JOB = job({ type: "po.scrape" });
const DONE = {
  ...JOB,
  status: "done",
  progress: { total: 2, done: 1, skipped: 0, failed: 1, current: null },
  summary: { skippedDocuments: [], failedDocuments: [{ document: "4500003", reason: "Page not found" }], flags: {} },
};

function syncApi(extra: FakeApi = {}): FakeApi {
  return {
    ...signedIn(true),
    "GET /api/settings/bhel-login": { username: "portal-user", passwordSaved: true },
    "POST /api/bhel/session": { sessionId: SESSION, captchaPng: "iVBORw==" },
    ...extra,
  };
}

const CODES_OK: FakeApi = {
  [`POST /api/bhel/session/${SESSION}/captcha`]: { step: "otp", message: null },
  [`POST /api/bhel/session/${SESSION}/otp`]: { step: "ready" },
  [`DELETE /api/bhel/session/${SESSION}`]: { ok: true },
};

/** The one open step, by its title. */
const step = (name: string) => screen.findByRole("region", { name });
const current = () => document.querySelector('[aria-current="step"]')?.textContent;
const username = () => screen.getByLabelText<HTMLInputElement>("BHEL username");
const password = () => screen.getByLabelText<HTMLInputElement>("BHEL password");
/** Presses a button once it can be pressed: the login waits for the stored one. */
async function press(name: string) {
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(false));
  await userEvent.click(screen.getByRole("button", { name }));
}

async function typeCaptcha(code: string) {
  await userEvent.type(await screen.findByLabelText("Code in the picture"), code);
  await press("Send code");
}

async function typeOtp(code: string) {
  await userEvent.type(await screen.findByLabelText("OTP from your email"), code);
  await press("Finish login");
}

async function logIn() {
  await press("Log in to BHEL");
  await typeCaptcha("AB12C");
  await typeOtp("123456");
  await step("Choose what to get");
}

describe("Get from BHEL (SPEC-19 PR 5)", () => {
  it("shows the steps in order with only the login open, and the upload of saved pages", async () => {
    stubApi(syncApi());
    renderApp("/po/ingest-bhel");
    expect(await screen.findByRole("heading", { name: "Get from BHEL" })).toBeTruthy();
    const steps = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(steps.map((li) => li.textContent)).toEqual([
      expect.stringContaining("Log in to BHEL"),
      expect.stringContaining("Type the codes"),
      expect.stringContaining("Choose what to get"),
      expect.stringContaining("See the result"),
    ]);
    expect(current()).toContain("Log in to BHEL");
    expect(screen.queryByLabelText("Code in the picture")).toBeNull();
    expect(screen.queryByRole("button", { name: "Get orders" })).toBeNull();
    const saved = within(screen.getByRole("region", { name: "Already saved the BHEL pages?" }));
    expect(saved.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Upload orders",
      "Upload store receipts",
      "Add a whole folder",
    ]);
  });

  it("shows the saved username and the password only as saved; logging in with them saves nothing", async () => {
    const calls = stubApi(syncApi());
    renderApp("/po/ingest-bhel");
    await step("Log in to BHEL");
    await waitFor(() => expect(username().value).toBe("portal-user"));
    expect(password().value).toBe("");
    expect(password().placeholder).toBe("Saved");
    // Real text tied to the field, not only the placeholder.
    expect(document.getElementById(password().getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Password saved. Leave this empty to keep it.",
    );
    expect(screen.getByRole("link", { name: "Change in Settings" }).getAttribute("href")).toBe("/settings");
    await press("Log in to BHEL");
    await step("Type the codes");
    expect(calls.some((c) => c.route === "PUT /api/settings/bhel-login")).toBe(false);
  });

  it("a username and password typed here are saved, then the login starts", async () => {
    const calls = stubApi(
      syncApi({
        "GET /api/settings/bhel-login": { username: null, passwordSaved: false },
        "PUT /api/settings/bhel-login": { username: "portal-user", passwordSaved: true },
      }),
    );
    renderApp("/po/ingest-bhel");
    await step("Log in to BHEL");
    await waitFor(() => expect(password().placeholder).toBe("Not saved"));
    await press("Log in to BHEL");
    expect(await screen.findByText("Enter the BHEL username.")).toBeTruthy();
    await userEvent.type(username(), " portal-user ");
    await press("Log in to BHEL");
    expect(await screen.findByText("Enter the BHEL password.")).toBeTruthy();
    expect(calls.some((c) => c.route === "POST /api/bhel/session")).toBe(false);

    await userEvent.type(password(), "portal-secret{Enter}");
    await step("Type the codes");
    const sent = calls.filter((c) => c.route.startsWith("PUT") || c.route === "POST /api/bhel/session");
    expect(sent.map((c) => c.route)).toEqual(["PUT /api/settings/bhel-login", "POST /api/bhel/session"]);
    expect(sent[0]?.body).toEqual({ username: "portal-user", password: "portal-secret" });
    // The typed password does not stay on the page (INV-81), also when the login comes back.
    expect(document.body.innerHTML).not.toContain("portal-secret");
    await press("Cancel");
    await step("Log in to BHEL");
    expect(password().value).toBe("");
  });

  it("a refused save says why, keeps what was typed and starts no login", async () => {
    const calls = stubApi(
      syncApi({ "PUT /api/settings/bhel-login": reply(500, { code: "internal", message: "Something went wrong." }) }),
    );
    renderApp("/po/ingest-bhel");
    await userEvent.type(await screen.findByLabelText("BHEL password"), "portal-secret");
    await waitFor(() => expect(username().value).toBe("portal-user"));
    await press("Log in to BHEL");
    expect(await screen.findByText("Something went wrong.")).toBeTruthy();
    expect(password().value).toBe("portal-secret");
    expect(calls.some((c) => c.route === "POST /api/bhel/session")).toBe(false);
  });

  it("the login waits until the stored login is known, also on Enter", async () => {
    let answer: (value: unknown) => void = () => {};
    const calls = stubApi(
      syncApi({ "GET /api/settings/bhel-login": () => new Promise((resolve) => (answer = resolve)) }),
    );
    renderApp("/po/ingest-bhel");
    await step("Log in to BHEL");
    const login = () => screen.getByRole<HTMLButtonElement>("button", { name: "Log in to BHEL" });
    expect(login().disabled).toBe(true);
    await userEvent.type(username(), "{Enter}");
    fireEvent.submit(username());
    expect(calls.some((c) => c.route === "POST /api/bhel/session")).toBe(false);
    expect(current()).toContain("Log in to BHEL");
    answer({ username: "portal-user", passwordSaved: true });
    await waitFor(() => expect(login().disabled).toBe(false));
  });

  it("a stored login that cannot be read says so; it asks for what is missing, and Try again reads it", async () => {
    let answer: unknown = reply(500, { code: "internal", message: "Something went wrong." });
    const calls = stubApi(syncApi({ "GET /api/settings/bhel-login": () => answer }));
    renderApp("/po/ingest-bhel");
    expect(await screen.findByText("Your saved BHEL login could not be read. Try again.")).toBeTruthy();
    await press("Log in to BHEL");
    expect(await screen.findByText("Enter the BHEL username.")).toBeTruthy();
    expect(calls.some((c) => c.route === "POST /api/bhel/session")).toBe(false);
    answer = { username: "portal-user", passwordSaved: true };
    await press("Try again");
    await waitFor(() => expect(username().value).toBe("portal-user"));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.queryByText("Enter the BHEL username.")).toBeNull();
  });

  it("asks again in place after a wrong captcha, then takes the OTP and gets the orders with the session", async () => {
    let captchas = 0;
    const calls = stubApi(
      syncApi({
        ...CODES_OK,
        [`POST /api/bhel/session/${SESSION}/captcha`]: () =>
          ++captchas === 1
            ? { step: "captcha", captchaPng: "AAAA", message: "The captcha was wrong. Type the new one." }
            : { step: "otp", message: null },
        "POST /api/jobs": JOB,
        [`GET /api/jobs/${JOB.id}`]: { job: DONE, events: [] },
      }),
    );
    renderApp("/po/ingest-bhel");
    await press("Log in to BHEL");
    await typeCaptcha("WRONG");
    expect(await screen.findByText("The captcha was wrong. Type the new one.")).toBeTruthy();
    expect(screen.getByRole<HTMLImageElement>("img", { name: "Code from BHEL" }).src).toBe(
      "data:image/png;base64,AAAA",
    );
    expect(screen.getByLabelText<HTMLInputElement>("Code in the picture").value).toBe("");

    await typeCaptcha("AB12C");
    await typeOtp("123456");
    await step("Choose what to get");
    await press("Get orders");
    expect(calls.find((c) => c.route === "POST /api/jobs")?.body).toEqual({
      type: "po.scrape",
      sessionId: SESSION,
      limit: 1,
    });
    expect(calls.filter((c) => c.route.includes("/captcha")).map((c) => c.body)).toEqual([
      { captcha: "WRONG" },
      { captcha: "AB12C" },
    ]);
    // The job closed the login when it ended: the result in words, the failed page listed, a link to the orders.
    const result = within(await step("Finished"));
    expect(result.getByRole("status").textContent).toBe("1 order saved, 1 could not be read");
    expect(within(result.getByRole("list", { name: "Not added" })).getByText("4500003")).toBeTruthy();
    expect(result.getByRole("link", { name: "See orders" }).getAttribute("href")).toBe("/po");
    expect(current()).toContain("See the result");
  });

  it("a receipts run sends the typed order numbers as ids", async () => {
    const calls = stubApi(
      syncApi({
        ...CODES_OK,
        "POST /api/jobs": { ...JOB, type: "srv.scrape" },
        [`GET /api/jobs/${JOB.id}`]: { job: { ...JOB, type: "srv.scrape", status: "running" }, events: [] },
      }),
    );
    renderApp("/po/ingest-bhel");
    await logIn();
    await press("Store receipts (SRV)");
    const numbers = () => screen.getByLabelText("Or only these order numbers");
    const start = () => screen.getByRole("button", { name: "Get store receipts" });
    await userEvent.type(numbers(), "4500001, 45X");
    expect(await screen.findByText("Check this order number: 45X. It has only digits, up to 10.")).toBeTruthy();
    expect(start().hasAttribute("disabled")).toBe(true);
    await userEvent.type(numbers(), "{Backspace}{Backspace}{Backspace}4500002");
    expect(screen.getByText("Order numbers typed: 2")).toBeTruthy();
    expect(screen.getByLabelText("Receipts for how many orders").hasAttribute("disabled")).toBe(true);
    await userEvent.click(start());
    await waitFor(() =>
      expect(calls.find((c) => c.route === "POST /api/jobs")?.body).toEqual({
        type: "srv.scrape",
        sessionId: SESSION,
        poIds: ["4500001", "4500002"],
      }),
    );
    await step("Getting store receipts from BHEL");
  });

  it("a refused start says why and stays on the choice", async () => {
    stubApi(
      syncApi({
        ...CODES_OK,
        "POST /api/jobs": reply(409, {
          code: "job-running",
          message: "Another job is running. Wait for it to finish.",
        }),
      }),
    );
    renderApp("/po/ingest-bhel");
    await logIn();
    await press("Get orders");
    expect(await screen.findByText("Another job is running. Wait for it to finish.")).toBeTruthy();
    expect(current()).toContain("Choose what to get");
  });

  it("a refused login says why in plain words, back at the login to try again", async () => {
    const message = "BHEL sync needs Microsoft Edge. Folder import still works.";
    stubApi(syncApi({ "POST /api/bhel/session": reply(409, { code: "edge-unavailable", message }) }));
    renderApp("/po/ingest-bhel");
    await press("Log in to BHEL");
    expect(await within(await step("Log in to BHEL")).findByText(message)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Log in to BHEL" })).toBeTruthy();
  });

  it("getting more after a run starts at the login again, since the job closed it", async () => {
    const calls = stubApi(
      syncApi({ ...CODES_OK, "POST /api/jobs": JOB, [`GET /api/jobs/${JOB.id}`]: { job: DONE, events: [] } }),
    );
    renderApp("/po/ingest-bhel");
    await logIn();
    await press("Get orders");
    await step("Finished");
    await press("Get more from BHEL");
    await step("Log in to BHEL");
    expect(screen.queryByRole("button", { name: "Get orders" })).toBeNull();
    expect(calls.filter((c) => c.route === "POST /api/jobs")).toHaveLength(1);
  });

  it("Cancel while connecting: the late session is closed and the login stays open", async () => {
    let open: (value: unknown) => void = () => {};
    const calls = stubApi(
      syncApi({ ...CODES_OK, "POST /api/bhel/session": () => new Promise((resolve) => (open = resolve)) }),
    );
    renderApp("/po/ingest-bhel");
    await press("Log in to BHEL");
    expect(await screen.findByText("Opening the BHEL website. Wait a moment…")).toBeTruthy();
    await press("Cancel");
    await step("Log in to BHEL");

    open({ sessionId: SESSION, captchaPng: "iVBORw==" });
    await waitFor(() => expect(calls.some((c) => c.route === `DELETE /api/bhel/session/${SESSION}`)).toBe(true));
    expect(current()).toContain("Log in to BHEL");
  });

  it("Cancel while a captcha is out: its late answer changes nothing", async () => {
    let answer: (value: unknown) => void = () => {};
    stubApi(
      syncApi({
        ...CODES_OK,
        [`POST /api/bhel/session/${SESSION}/captcha`]: () => new Promise((resolve) => (answer = resolve)),
      }),
    );
    renderApp("/po/ingest-bhel");
    await press("Log in to BHEL");
    await typeCaptcha("AB12C");
    await press("Cancel");
    await step("Log in to BHEL");

    answer({ step: "otp", message: null });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(current()).toContain("Log in to BHEL");
    expect(screen.queryByLabelText("OTP from your email")).toBeNull();
  });

  it("Log out of BHEL closes the BHEL session", async () => {
    const calls = stubApi(syncApi(CODES_OK));
    renderApp("/po/ingest-bhel");
    await logIn();
    await press("Log out of BHEL");
    await step("Log in to BHEL");
    expect(calls.some((c) => c.route === `DELETE /api/bhel/session/${SESSION}`)).toBe(true);
  });
});
