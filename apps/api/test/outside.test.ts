// The Claude and Groq adapters over a fake `fetch`: what is sent, which failures are tried again, and that no error
// carries the key (INV-81). No test calls the real services.
import { describe, expect, it } from "vite-plus/test";

import { createClaude, createGroq } from "../src/platform/outside.ts";
import { OutsideError } from "../src/ports/assistant.ts";

const KEY = "test-key-1";
const REQUEST = {
  system: "Be brief.",
  tools: [{ name: "query", description: "Search", input_schema: { type: "object" } }],
  messages: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
  mayUseTools: true,
  signal: new AbortController().signal,
} as const;

/** A `fetch` that gives these answers in turn and keeps what was sent. */
function fakeFetch(...answers: (Response | Error)[]) {
  const sent: { url: string; init: RequestInit }[] = [];
  const waits: number[] = [];
  const send = (url: string, init: RequestInit) => {
    sent.push({ url, init });
    const answer = answers[sent.length - 1];
    return answer instanceof Response ? Promise.resolve(answer) : Promise.reject(answer ?? new Error("no answer"));
  };
  const wait = (ms: number) => {
    waits.push(ms);
    return Promise.resolve();
  };
  return { sent, waits, options: { fetch: send as typeof fetch, wait } };
}
const answered = (status: number, body: unknown) => Response.json(body, { status });
const refused = (status: number, type: string, message: string) =>
  answered(status, { type: "error", error: { type, message } });
const failure = (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (error: unknown) => error,
  );

describe("Claude", () => {
  it("sends the conversation with the key in its header only, and reads the reply", async () => {
    const content = [{ type: "tool_use", id: "t1", name: "query", input: { from: "orders" } }];
    const { sent, options } = fakeFetch(answered(200, { stop_reason: "tool_use", content }));
    expect(await createClaude(options).reply(KEY, REQUEST)).toEqual({ stop: "tools", content });

    const [{ url, init }] = sent as [(typeof sent)[0]];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(new Headers(init.headers).get("x-api-key")).toBe(KEY);
    expect(String(init.body)).not.toContain(KEY);
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: "claude-opus-5-6",
      system: [{ type: "text", text: REQUEST.system, cache_control: { type: "ephemeral" } }],
      tools: REQUEST.tools,
      tool_choice: { type: "auto" },
      messages: REQUEST.messages,
    });
  });

  it("asks for words only on the last step", async () => {
    const { sent, options } = fakeFetch(answered(200, { stop_reason: "end_turn", content: [] }));
    await createClaude(options).reply(KEY, { ...REQUEST, mayUseTools: false });
    expect(JSON.parse(String(sent[0]?.init.body))).toMatchObject({ tool_choice: { type: "none" } });
  });

  it.each([
    ["end_turn", "answer"],
    ["refusal", "refused"],
    ["max_tokens", "cut-off"],
    ["schema_enforcement_failed", "cut-off"],
    ["something_new", "cut-off"],
  ])("%s is %s", async (stop_reason, stop) => {
    const { options } = fakeFetch(answered(200, { stop_reason, content: [] }));
    expect((await createClaude(options).reply(KEY, REQUEST)).stop).toBe(stop);
  });

  it("tries again twice when the service is busy, then gives up", async () => {
    const busy = () => refused(529, "overloaded_error", "Overloaded");
    const ok = fakeFetch(busy(), busy(), answered(200, { stop_reason: "end_turn", content: [] }));
    expect((await createClaude(ok.options).reply(KEY, REQUEST)).stop).toBe("answer");
    expect(ok.waits).toEqual([1000, 3000]);

    const never = fakeFetch(busy(), busy(), busy());
    expect(await failure(createClaude(never.options).reply(KEY, REQUEST))).toMatchObject({ problem: "busy" });
    expect(never.sent).toHaveLength(3);
  });

  it.each([
    [401, "authentication_error", "invalid x-api-key", "key"],
    [402, "billing_error", "billing", "billing"],
    [400, "invalid_request_error", "Your credit balance is too low", "billing"],
    [400, "invalid_request_error", "prompt is too long: 1000001 tokens", "too-long"],
    [429, "rate_limit_error", "slow down", "limit"],
    [400, "invalid_request_error", "tools.0: bad", "other"],
  ])("%i %s (%s) is %s, tried once", async (status, type, message, problem) => {
    const { sent, options } = fakeFetch(refused(status, type, message));
    const error = await failure(createClaude(options).reply(KEY, REQUEST));
    expect(error).toBeInstanceOf(OutsideError);
    expect(error).toMatchObject({ problem });
    expect(String(error)).not.toContain(KEY);
    expect(sent).toHaveLength(1);
  });

  it("no connection is offline after one more try, and the error does not carry the cause", async () => {
    const down = () => new TypeError(`fetch failed for ${KEY}`, { cause: { code: "ENOTFOUND" } });
    const { sent, options } = fakeFetch(down(), down());
    const error = await failure(createClaude(options).reply(KEY, REQUEST));
    expect(error).toMatchObject({ problem: "offline" });
    expect(String(error)).not.toContain(KEY);
    expect(String(error)).toContain("ENOTFOUND");
    expect(sent).toHaveLength(2);
  });

  const DONE = () => answered(200, { stop_reason: "end_turn", content: [] });
  const cutOff = () =>
    new Response(
      new ReadableStream({
        start: (stream) => {
          stream.enqueue(new TextEncoder().encode('{"stop_reason":'));
          stream.error(new TypeError("terminated"));
        },
      }),
    );

  it("a connection cut while the reply arrives is tried once more", async () => {
    const ok = fakeFetch(cutOff(), DONE());
    expect((await createClaude(ok.options).reply(KEY, REQUEST)).stop).toBe("answer");
    const never = fakeFetch(cutOff(), cutOff());
    expect(await failure(createClaude(never.options).reply(KEY, REQUEST))).toMatchObject({ problem: "offline" });
  });

  it("a page that is not JSON is offline: the network wants a login first", async () => {
    const page = () => new Response("<html>Log in</html>");
    const { options } = fakeFetch(page(), page());
    expect(await failure(createClaude(options).reply(KEY, REQUEST))).toMatchObject({ problem: "offline" });
  });

  it.each([
    { stop_reason: "end_turn", content: "words" },
    { stop_reason: "tool_use", content: [{ type: "tool_use" }] },
    null,
  ])("an answer of another shape is refused: %j", async (body) => {
    const { options } = fakeFetch(answered(200, body));
    expect(await failure(createClaude(options).reply(KEY, REQUEST))).toMatchObject({ problem: "other" });
  });

  it("too many requests is tried again when the service asks for a short wait", async () => {
    const limited = (after: string) => {
      const res = refused(429, "rate_limit_error", "slow down");
      res.headers.set("retry-after", after);
      return res;
    };
    const short = fakeFetch(limited("2"), DONE());
    expect((await createClaude(short.options).reply(KEY, REQUEST)).stop).toBe("answer");
    expect(short.waits).toEqual([2000]);
    const long = fakeFetch(limited("60"));
    expect(await failure(createClaude(long.options).reply(KEY, REQUEST))).toMatchObject({ problem: "limit" });
  });

  it("no reply in time is busy, not offline, and is not waited for again", async () => {
    const { sent, options } = fakeFetch(new DOMException("timed out", "TimeoutError"));
    expect(await failure(createClaude(options).reply(KEY, REQUEST))).toMatchObject({ problem: "busy" });
    expect(sent).toHaveLength(1);
  });

  it("a given up question ends its call", async () => {
    const stop = new AbortController();
    const hangs = ((_url: string, init: RequestInit) =>
      new Promise((_, reject) =>
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
      )) as typeof fetch;
    const reply = failure(createClaude({ fetch: hangs }).reply(KEY, { ...REQUEST, signal: stop.signal }));
    stop.abort();
    expect(await reply).toMatchObject({ problem: "stopped" });
  });
});

describe("Groq", () => {
  it("sends the recording named by its type, asks for Roman letters and trims the text", async () => {
    const { sent, options } = fakeFetch(answered(200, { text: " Order ka challan banao. " }));
    const recording = { bytes: Uint8Array.of(1, 2, 3), type: "audio/webm;codecs=opus" };
    expect(await createGroq(options).transcribe(KEY, recording)).toBe("Order ka challan banao.");

    const [{ url, init }] = sent as [(typeof sent)[0]];
    expect(url).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    const form = init.body as FormData;
    expect([form.get("model"), form.get("language")]).toEqual(["whisper-large-v3", "en"]);
    // Whisper repeats its hint into unclear audio: a number there would turn up in a question.
    expect(String(form.get("prompt"))).not.toMatch(/\d/);
    const file = form.get("file") as File;
    expect(file.name).toBe("recording.webm");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(recording.bytes);
  });
});
