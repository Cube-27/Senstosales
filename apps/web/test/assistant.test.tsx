// @vitest-environment jsdom
// The assistant's panel (A-30): asking by typing and by voice, the steps, the answers' tables, bars and files, and what
// the user reads when something fails. The API and the microphone are fakes; values are synthetic (C1).
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { type FakeApi, fileReply, renderApp, reply, signedIn, stubApi } from "./app.tsx";

const CONVERSATION = "01J0000000000000000000000C";
const RESULT = "01J0000000000000000000000R";
const ORDER = "01J0000000000000000000000P";
const NEXT = `POST /api/assistant/${CONVERSATION}/next`;
const EXCEL = `GET /api/assistant/results/${RESULT}/excel`;

const answer = (parts: object = {}) => ({ text: "Two orders are late.", blocks: [], files: [], open: null, ...parts });
const done = (parts?: object) => ({ conversationId: CONVERSATION, state: "done", note: "", answer: answer(parts) });
const working = (note: string) => ({ conversationId: CONVERSATION, state: "working", note, answer: null });
const failed = (note: string) => ({ conversationId: CONVERSATION, state: "failed", note, answer: null });
const TABLE = {
  kind: "table",
  resultId: RESULT,
  title: "Late orders",
  columns: [
    { label: "Order", numeric: false },
    { label: "Left to send", numeric: true },
  ],
  rows: [
    { cells: ["4500001", "₹400.00"], opens: { kind: "order", id: ORDER } },
    { cells: ["4500002", "₹50.00"], opens: null },
  ],
  total: 206,
};

const saved: string[] = [];
beforeEach(() => {
  saved.length = 0;
  // jsdom has neither object URLs nor downloads: the anchor's name is what would be saved.
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Opens the panel over Settings, with both keys saved unless `extra` says otherwise. */
async function openPanel(extra: FakeApi) {
  const calls = stubApi({
    ...signedIn(true),
    "GET /api/assistant": { claudeKeySaved: true, groqKeySaved: true },
    "GET /api/supplier": () => new Promise(() => {}),
    "GET /api/settings": () => new Promise(() => {}),
    ...extra,
  });
  const app = renderApp("/settings");
  await userEvent.click(await screen.findByRole("button", { name: "Ask" }));
  const panel = await screen.findByRole("region", { name: "Ask about your work" });
  return { calls, panel, ...app };
}
const question = () => screen.findByRole("textbox", { name: "Your question" });
async function type(text: string) {
  const box = await question();
  await waitFor(() => expect((box as HTMLTextAreaElement).disabled).toBe(false));
  await userEvent.type(box, text);
}

describe("asking", () => {
  it("follows the steps to the answer, and the next question goes on in the same conversation", async () => {
    let step = 0;
    let release = (): void => {};
    const { calls, panel } = await openPanel({
      "POST /api/assistant/ask": () => working("Looking through orders"),
      [NEXT]: () => {
        step += 1;
        return step === 1 ? new Promise((resolve) => (release = () => resolve(done()))) : done();
      },
    });
    await type("Which orders are late?{Enter}");
    expect(await within(panel).findByText("Looking through orders")).toBeTruthy();
    act(() => release());
    expect(await within(panel).findByText("Two orders are late.")).toBeTruthy();
    expect(within(panel).getByText("Which orders are late?")).toBeTruthy();

    await type("and which is oldest?{Enter}");
    await waitFor(() => expect(within(panel).getAllByText("Two orders are late.")).toHaveLength(2));
    const asked = calls.filter((c) => c.route === "POST /api/assistant/ask").map((c) => c.body);
    expect(asked).toEqual([
      { conversationId: null, text: "Which orders are late?" },
      { conversationId: CONVERSATION, text: "and which is oldest?" },
    ]);
  });

  it("fills the page in full screen, and goes back to the side when a record is opened", async () => {
    const { panel, router } = await openPanel({ "POST /api/assistant/ask": () => done({ blocks: [TABLE] }) });
    await type("late?{Enter}");
    const link = await within(panel).findByRole("link", { name: "4500001" });
    await userEvent.click(within(panel).getByRole("button", { name: "Full screen" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Side view" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Full screen" }));
    await userEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/po/${ORDER}`));
    expect(await within(panel).findByRole("button", { name: "Full screen" })).toBeTruthy();
    // Also when the record is the page already under the panel.
    await userEvent.click(within(panel).getByRole("button", { name: "Full screen" }));
    await userEvent.click(link);
    expect(await within(panel).findByRole("button", { name: "Full screen" })).toBeTruthy();
  });

  it("goes back to the side when a page is chosen in the sidebar", async () => {
    const { panel, router } = await openPanel({});
    await userEvent.click(await within(panel).findByRole("button", { name: "Full screen" }));
    await userEvent.click(screen.getByRole("link", { name: "History" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/system/ledger"));
    expect(await within(panel).findByRole("button", { name: "Full screen" })).toBeTruthy();
    expect(panel.hidden).toBe(false);
  });

  it("Escape leaves full screen first, then closes", async () => {
    const { panel } = await openPanel({});
    await userEvent.click(await within(panel).findByRole("button", { name: "Full screen" }));
    await userEvent.click(await question());
    await userEvent.keyboard("{Escape}");
    expect(within(panel).getByRole("button", { name: "Full screen" })).toBeTruthy();
    expect(panel.hidden).toBe(false);
    await userEvent.keyboard("{Escape}");
    expect(panel.hidden).toBe(true);
  });

  it("New forgets the conversation", async () => {
    const { calls, panel } = await openPanel({ "POST /api/assistant/ask": () => done() });
    await type("one{Enter}");
    await within(panel).findByText("Two orders are late.");
    await userEvent.click(within(panel).getByRole("button", { name: "New" }));
    expect(within(panel).queryByText("Two orders are late.")).toBeNull();
    await userEvent.click(within(panel).getByRole("button", { name: "Which orders are late?" }));
    await within(panel).findByText("Two orders are late.");
    expect(calls.at(-1)?.body).toEqual({ conversationId: null, text: "Which orders are late?" });
  });

  it("puts the cursor in the question each time it opens, and back on Ask when it closes", async () => {
    await openPanel({});
    await waitFor(async () => expect(document.activeElement).toBe(await question()));
    await userEvent.keyboard("half a que{Escape}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ask" }));
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(await question());
    expect(((await question()) as HTMLTextAreaElement).value).toBe("half a que");
  });

  it("closing keeps the conversation, and the question goes on being answered", async () => {
    let release = (): void => {};
    const { panel } = await openPanel({
      "POST /api/assistant/ask": () => new Promise((resolve) => (release = () => resolve(done()))),
    });
    await type("one{Enter}");
    await userEvent.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Ask about your work" })).toBeNull();
    act(() => release());
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await within(panel).findByText("Two orders are late.")).toBeTruthy();
  });

  it("shows a table as soon as it is ready, while the words are still being written", async () => {
    let release = (): void => {};
    const early = { ...working("Preparing the answer"), answer: answer({ text: "", blocks: [TABLE] }) };
    const { panel } = await openPanel({
      "POST /api/assistant/ask": early,
      [NEXT]: () => new Promise((resolve) => (release = () => resolve(done({ blocks: [TABLE] })))),
    });
    await type("late?{Enter}");
    expect(await within(panel).findByRole("table", { name: "Late orders" })).toBeTruthy();
    expect(within(panel).getByText("Preparing the answer")).toBeTruthy();
    await act(async () => release());
    expect(await within(panel).findByText("Two orders are late.")).toBeTruthy();
    expect(within(panel).getAllByRole("table")).toHaveLength(1);
  });

  it("a correction sent before the first reply takes the question along", async () => {
    const { calls } = await openPanel({
      "POST /api/assistant/ask": () => new Promise(() => {}),
    });
    await type("billed in March?{Enter}");
    await type("I meant May{Enter}");
    await waitFor(() => expect(calls.filter((c) => c.route === "POST /api/assistant/ask")).toHaveLength(2));
    expect(calls.at(-1)?.body).toEqual({ conversationId: null, text: "billed in March?\nI meant May" });
  });

  it("Stop drops an answer that arrives late", async () => {
    let release = (): void => {};
    const { panel } = await openPanel({
      "POST /api/assistant/ask": () => new Promise((resolve) => (release = () => resolve(done()))),
    });
    await type("one{Enter}");
    await userEvent.click(await within(panel).findByRole("button", { name: "Stop" }));
    await act(async () => release());
    expect(within(panel).getByText("Stopped.")).toBeTruthy();
    expect(within(panel).queryByText("Two orders are late.")).toBeNull();
  });
});

describe("answers", () => {
  it("shows a table with a link per row, says what is left out and gives it as Excel", async () => {
    const { panel } = await openPanel({
      "POST /api/assistant/ask": () => done({ blocks: [TABLE] }),
      [EXCEL]: fileReply("Late orders.xlsx"),
    });
    await type("late?{Enter}");
    const table = await within(panel).findByRole("table", { name: "Late orders" });
    expect(within(table).getByRole("link", { name: "4500001" }).getAttribute("href")).toBe(`/po/${ORDER}`);
    expect(within(table).queryByRole("link", { name: "4500002" })).toBeNull();
    expect(within(panel).getByText("First 2 of 206. The Excel file has all of them.")).toBeTruthy();
    await userEvent.click(within(panel).getByRole("button", { name: "Excel" }));
    await waitFor(() => expect(saved).toEqual(["Late orders.xlsx"]));
  });

  it("shows bars with their values", async () => {
    const bars = [
      { label: "Apr 2026", value: "₹5.00", percent: 50 },
      { label: "May 2026", value: "₹10.00", percent: 100 },
    ];
    const { panel } = await openPanel({
      "POST /api/assistant/ask": () =>
        done({ blocks: [{ kind: "bars", resultId: RESULT, title: "Billed", bars, total: 2 }] }),
    });
    await type("bills?{Enter}");
    const items = within(await within(panel).findByRole("list", { name: "Billed" })).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["Apr 2026₹5.00", "May 2026₹10.00"]);
  });

  it("downloads the asked files one after another through their own routes", async () => {
    const files = [
      { file: "challan", id: ORDER, label: "Challan 71" },
      { file: "order_register", from: "2025-04-01", label: "Order register" },
    ];
    const { calls } = await openPanel({
      "POST /api/assistant/ask": () => done({ files }),
      [`GET /api/dc/${ORDER}/excel`]: fileReply("DC_71.xlsx"),
      "GET /api/reports/po-register/export": fileReply("PO_Register.xlsx"),
    });
    await type("challan 71 excel{Enter}");
    await waitFor(() => expect(saved).toEqual(["DC_71.xlsx", "PO_Register.xlsx"]));
    expect(calls.at(-1)?.url.search).toBe("?from=2025-04-01");
  });

  it("opens the screen that was asked for and stays open beside it", async () => {
    const { router, panel } = await openPanel({
      "POST /api/assistant/ask": () => done({ open: { screen: "new_challan" } }),
    });
    await type("new challan{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/dc/create"));
    expect(panel.hidden).toBe(false);
  });
});

describe("when it fails", () => {
  it("says why and tries the failed step again", async () => {
    const { calls, panel } = await openPanel({
      "POST /api/assistant/ask": () => failed("No internet. Check the connection and try again."),
      [NEXT]: () => done(),
    });
    await type("late?{Enter}");
    expect(await within(panel).findByText("No internet. Check the connection and try again.")).toBeTruthy();
    await userEvent.click(within(panel).getByRole("button", { name: "Try again" }));
    expect(await within(panel).findByText("Two orders are late.")).toBeTruthy();
    expect(calls.at(-1)?.route).toBe(NEXT);
  });

  it("asks again from the start when the app no longer has the conversation", async () => {
    let asked = 0;
    const { calls, panel } = await openPanel({
      "POST /api/assistant/ask": () => {
        asked += 1;
        return asked === 2
          ? reply(404, { code: "conversation-not-found", message: "This conversation has ended." })
          : done();
      },
    });
    await type("one{Enter}");
    await within(panel).findByText("Two orders are late.");
    await type("two{Enter}");
    await within(panel).findByText("This conversation has ended.");
    await userEvent.click(within(panel).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(panel).getAllByText("Two orders are late.")).toHaveLength(2));
    expect(calls.at(-1)?.body).toEqual({ conversationId: null, text: "two" });
  });

  it("without a Claude key it says where to save one, and nothing can be asked", async () => {
    const { panel } = await openPanel({ "GET /api/assistant": { claudeKeySaved: false, groqKeySaved: true } });
    expect(await within(panel).findByRole("link", { name: "Open Settings" })).toBeTruthy();
    expect(((await question()) as HTMLTextAreaElement).disabled).toBe(true);
    expect(within(panel).getByRole<HTMLButtonElement>("button", { name: "Speak" }).disabled).toBe(true);
  });
});

describe("speaking", () => {
  /** A microphone that records `sound`, or refuses. */
  function stubMicrophone(refuse?: DOMException, ready: Promise<void> = Promise.resolve()) {
    const track = { stop: vi.fn() };
    const getUserMedia = vi.fn(() =>
      refuse ? Promise.reject(refuse) : ready.then(() => ({ getTracks: () => [track] }) as unknown as MediaStream),
    );
    vi.stubGlobal("navigator", Object.assign(navigator, { mediaDevices: { getUserMedia } }));
    vi.stubGlobal(
      "MediaRecorder",
      class extends EventTarget {
        state = "inactive";
        mimeType = "audio/webm;codecs=opus";
        start(): void {
          this.state = "recording";
        }
        stop(): void {
          this.state = "inactive";
          this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob(["sound"]) }));
          this.dispatchEvent(new Event("stop"));
        }
      },
    );
    return { track };
  }
  const press = async (panel: HTMLElement, name: string) => {
    const button = await within(panel).findByRole<HTMLButtonElement>("button", { name });
    await waitFor(() => expect(button.disabled).toBe(false));
    await userEvent.click(button);
  };

  it("sends the recording, shows what was heard as the question and turns the microphone off", async () => {
    const { track } = stubMicrophone();
    const { calls, panel } = await openPanel({
      "POST /api/assistant/hear": { text: "Kitna maal baki hai?" },
      "POST /api/assistant/ask": () => done(),
    });
    await press(panel, "Speak");
    expect(await within(panel).findByText("Listening. Press Done when you finish.")).toBeTruthy();
    await press(panel, "Done");
    expect(await within(panel).findByText("Kitna maal baki hai?")).toBeTruthy();
    expect(await within(panel).findByText("Two orders are late.")).toBeTruthy();
    expect(track.stop).toHaveBeenCalled();
    const heard = calls.find((c) => c.route === "POST /api/assistant/hear");
    expect(heard?.body).toEqual({ audio: btoa("sound"), type: "audio/webm;codecs=opus" });
  });

  it("asks nothing when nothing was heard", async () => {
    stubMicrophone();
    const { calls, panel } = await openPanel({ "POST /api/assistant/hear": { text: "" } });
    await press(panel, "Speak");
    await press(panel, "Done");
    expect(await within(panel).findByText(/Nothing was heard/)).toBeTruthy();
    expect(calls.some((c) => c.route === "POST /api/assistant/ask")).toBe(false);
  });

  it("says when the microphone is blocked", async () => {
    stubMicrophone(new DOMException("denied", "NotAllowedError"));
    const { panel } = await openPanel({});
    await press(panel, "Speak");
    expect(await within(panel).findByText(/The microphone is blocked/)).toBeTruthy();
  });

  it("says when another program has the microphone", async () => {
    stubMicrophone(new DOMException("busy", "NotReadableError"));
    const { panel } = await openPanel({});
    await press(panel, "Speak");
    expect(await within(panel).findByText(/Another program is using the microphone/)).toBeTruthy();
  });

  it("turns the microphone off when recording cannot start", async () => {
    const { track } = stubMicrophone();
    vi.stubGlobal(
      "MediaRecorder",
      class {
        constructor() {
          throw new Error("not supported");
        }
      },
    );
    const { panel } = await openPanel({});
    await press(panel, "Speak");
    expect(await within(panel).findByText(/The microphone did not start/)).toBeTruthy();
    expect(track.stop).toHaveBeenCalled();
  });

  it("closing the panel while the microphone is turning on leaves it off", async () => {
    let allow = (): void => {};
    const { track } = stubMicrophone(undefined, new Promise((resolve) => (allow = resolve)));
    const { panel } = await openPanel({});
    await press(panel, "Speak");
    await press(panel, "Close");
    await act(async () => allow());
    await waitFor(() => expect(track.stop).toHaveBeenCalled());
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await within(panel).findByRole("button", { name: "Speak" })).toBeTruthy();
  });

  it("closing the panel while the words are being read asks nothing", async () => {
    stubMicrophone();
    let hear = (): void => {};
    const { calls, panel } = await openPanel({
      "POST /api/assistant/hear": () => new Promise((resolve) => (hear = () => resolve({ text: "late?" }))),
      "POST /api/assistant/ask": () => done(),
    });
    await press(panel, "Speak");
    await press(panel, "Done");
    await waitFor(() => expect(calls.some((c) => c.route === "POST /api/assistant/hear")).toBe(true));
    await press(panel, "Close");
    await act(async () => hear());
    expect(calls.some((c) => c.route === "POST /api/assistant/ask")).toBe(false);
  });

  it.each(["Close", "Ask"])("hiding the panel with %s turns the microphone off and sends nothing", async (name) => {
    const { track } = stubMicrophone();
    const { calls, panel } = await openPanel({});
    await press(panel, "Speak");
    await within(panel).findByRole("button", { name: "Done" });
    // The header's Ask button, which opened the panel, also hides it; the panel has one of the same name.
    const button = screen.getAllByRole("button", { name }).find((one) => name === "Close" || !panel.contains(one));
    await userEvent.click(button!);
    expect(track.stop).toHaveBeenCalled();
    expect(calls.some((c) => c.route.startsWith("POST /api/assistant"))).toBe(false);
  });
});

it("the login screen has no Ask button", async () => {
  stubApi(signedIn(false));
  renderApp("/auth/login");
  await waitFor(() => expect(document.querySelector("[data-auth-screen]")).not.toBeNull());
  expect(screen.queryByRole("button", { name: "Ask" })).toBeNull();
});
