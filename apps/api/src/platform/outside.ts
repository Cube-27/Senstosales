// The assistant's calls to Claude and Groq (ARCHITECTURE §3, A-30), over `fetch`. The addresses are constants. A
// failure becomes a problem the service words for the user; the key is in no error, since errors reach the log.
import { z } from "zod";

import { type Model, type ModelReply, OutsideError, type OutsideProblem, type Speech } from "../ports/assistant.ts";

const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL = "claude-opus-5-6";
const GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const GROQ_MODEL = "whisper-large-v3";

/**
 * How the words are likely to sound. Whisper repeats its hint into unclear audio, so the hint has no number in it.
 */
const SPEECH_HINT =
  "Order ka challan banao. Invoice bana do. Item, pieces, kilo, packets, lot number, kitna maal baki hai, Excel file download karo.";

/** Waits before the second and the third try of a call the service was too busy for. */
const RETRY_WAITS_MS = [1000, 3000];
/** Before the one more try after a cut connection. */
const DROPPED_WAIT_MS = 500;
/** A service that asks for a longer wait is told to the user instead. */
const LONGEST_ASKED_WAIT_S = 5;
/** Replies take 1 to 7 seconds; one this late is not coming. */
const CLAUDE_TIMEOUT_MS = 45_000;
const GROQ_TIMEOUT_MS = 30_000;

export interface OutsideOptions {
  readonly fetch?: typeof fetch;
  readonly wait?: (ms: number) => Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function problemOf(status: number): OutsideProblem {
  if (status === 401 || status === 403) return "key";
  if (status === 402) return "billing";
  if (status === 429) return "limit";
  if (status === 413) return "too-long";
  return status >= 500 ? "busy" : "other";
}

/** The service's own words for the log: its error type and message, or nothing when the body has none. */
function reasonOf(body: unknown): string {
  const error = (body as { error?: { type?: unknown; message?: unknown } } | null | undefined)?.error;
  return [error?.type, error?.message].filter((part) => typeof part === "string").join(": ");
}

/** `undefined` when the text is not JSON, such as the page of a network that asks to log in first. */
function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** What went wrong before a whole answer came. The cause may repeat the request, so only its code is kept. */
function unreachable(name: string, error: unknown, stopped: boolean): OutsideError {
  if (stopped) return new OutsideError("stopped", `${name} was no longer needed`);
  const { name: kind, cause } = error as { name?: string; cause?: { code?: unknown } };
  if (kind === "TimeoutError") return new OutsideError("busy", `${name} took too long`);
  const code = typeof cause?.code === "string" ? ` (${cause.code})` : "";
  return new OutsideError("offline", `${name} could not be reached${code}`);
}

/** The problem behind a refusal. An account without credit and too long a prompt are 400s that say so. */
function refusal(name: string, status: number, body: unknown): OutsideError {
  const reason = reasonOf(body);
  let problem = problemOf(status);
  if (problem === "other" && /credit balance|billing/i.test(reason)) problem = "billing";
  if (problem === "other" && /prompt is too long/i.test(reason)) problem = "too-long";
  return new OutsideError(problem, `${name} answered ${status} ${reason}`.trim());
}

/** How long to wait before trying again, or null to give up. */
function pauseAfter({ problem }: OutsideError, res: Response | null, attempt: number): number | null {
  if (res === null) return problem === "offline" && attempt === 0 ? DROPPED_WAIT_MS : null;
  if (problem === "busy") return RETRY_WAITS_MS[attempt] ?? null;
  const seconds = Number(res.headers.get("retry-after") ?? Number.NaN);
  return problem === "limit" && attempt === 0 && seconds <= LONGEST_ASKED_WAIT_S ? seconds * 1000 : null;
}

interface Call {
  readonly name: string;
  readonly url: string;
  readonly init: () => RequestInit;
  readonly timeoutMs: number;
  /** Ends the call early. */
  readonly signal?: AbortSignal;
}

/** One call's JSON answer, tried again when the service is busy or the connection was cut. */
async function call(
  { name, url, init, timeoutMs, signal: stop }: Call,
  { fetch: send = fetch, wait = sleep }: OutsideOptions,
): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null;
    let problem: OutsideError;
    try {
      const timeout = AbortSignal.timeout(timeoutMs);
      const answer = await send(url, { ...init(), signal: stop ? AbortSignal.any([stop, timeout]) : timeout });
      const body = parsedJson(await answer.text());
      if (answer.ok && body !== undefined) return body;
      if (answer.ok) problem = new OutsideError("offline", `${name} gave no JSON`);
      else {
        res = answer;
        problem = refusal(name, answer.status, body);
      }
    } catch (error) {
      problem = unreachable(name, error, stop?.aborted === true);
    }
    const pause = pauseAfter(problem, res, attempt);
    if (pause === null) throw problem;
    await wait(pause);
  }
}

/** Claude's answer as far as it is used here; the rest goes back to it as it came. */
const zReply = z.object({
  stop_reason: z.string().nullable(),
  content: z.array(
    z.union([
      z.looseObject({ type: z.literal("text"), text: z.string() }),
      z.looseObject({ type: z.literal("tool_use"), id: z.string(), name: z.string(), input: z.unknown() }),
      z.looseObject({ type: z.enum(["thinking", "redacted_thinking"]) }),
    ]),
  ),
});

const zHeard = z.object({ text: z.string() });

const STOPS: Readonly<Record<string, ModelReply["stop"]>> = {
  end_turn: "answer",
  stop_sequence: "answer",
  tool_use: "tools",
  refusal: "refused",
};

export function createClaude(options: OutsideOptions = {}): Model {
  return {
    async reply(key, { system, tools, messages, mayUseTools, signal }) {
      const init = () => ({
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: CLAUDE_MODEL,
          max_tokens: 16_000,
          // The service keeps the turns so far, and the tools and instructions on their own for the next conversation.
          cache_control: { type: "ephemeral" },
          thinking: { type: "adaptive" },
          output_config: { effort: "low" },
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          tools,
          tool_choice: { type: mayUseTools ? "auto" : "none" },
          messages,
        }),
      });
      const body = zReply.safeParse(
        await call({ name: "Claude", url: CLAUDE_URL, init, timeoutMs: CLAUDE_TIMEOUT_MS, signal }, options),
      );
      if (!body.success) throw new OutsideError("other", "Claude's answer has an unknown shape");
      const { stop_reason: reason, content } = body.data;
      if (reason === "model_context_window_exceeded") {
        throw new OutsideError("too-long", "Claude's context window is full");
      }
      return { stop: STOPS[reason ?? ""] ?? "cut-off", content };
    },
  };
}

/** `audio/webm;codecs=opus` -> `recording.webm`: Groq reads the format from the file name. */
function recordingName(type: string): string {
  const format = /^audio\/([\w.+-]+)/.exec(type)?.[1] ?? "webm";
  return `recording.${format === "mpeg" ? "mp3" : format.replace(/^x-/, "")}`;
}

export function createGroq(options: OutsideOptions = {}): Speech {
  return {
    async transcribe(key, { bytes, type }) {
      const init = () => {
        const form = new FormData();
        form.set("file", new Blob([new Uint8Array(bytes)], { type }), recordingName(type));
        form.set("model", GROQ_MODEL);
        // English spells Hindi speech in Roman letters, as the users type it, and answers sooner than guessing.
        form.set("language", "en");
        form.set("temperature", "0");
        form.set("prompt", SPEECH_HINT);
        return { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form };
      };
      const body = zHeard.safeParse(
        await call({ name: "Groq", url: GROQ_URL, init, timeoutMs: GROQ_TIMEOUT_MS }, options),
      );
      if (!body.success) throw new OutsideError("other", "Groq's answer has an unknown shape");
      return body.data.text.trim();
    },
  };
}
