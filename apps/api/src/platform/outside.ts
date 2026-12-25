// The assistant's calls to Claude and Groq (ARCHITECTURE §3, A-30), over `fetch`. The addresses are constants. A
// failure becomes a problem the service words for the user; the key is in no error, since errors reach the log.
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
const CLAUDE_TIMEOUT_MS = 120_000;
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
async function reasonOf(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { type?: unknown; message?: unknown } } | null;
  return [body?.error?.type, body?.error?.message].filter((part) => typeof part === "string").join(": ");
}

/** One call, tried again when the service is busy; a network failure or timeout is `offline`. */
async function call(
  name: string,
  url: string,
  init: () => RequestInit,
  timeoutMs: number,
  { fetch: send = fetch, wait = sleep }: OutsideOptions,
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await send(url, { ...init(), signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new OutsideError("offline", `${name} could not be reached`);
    }
    if (res.ok) return res;
    const problem = problemOf(res.status);
    const reason = await reasonOf(res);
    const pause = RETRY_WAITS_MS[attempt];
    if (problem !== "busy" || pause === undefined) {
      // An account without credit is a 400 that says so.
      const billing = problem === "other" && /credit balance|billing/i.test(reason);
      const tooLong = problem === "other" && /prompt is too long/i.test(reason);
      const refined = (billing && "billing") || (tooLong && "too-long") || problem;
      throw new OutsideError(refined, `${name} answered ${res.status} ${reason}`.trim());
    }
    await wait(pause);
  }
}

const STOPS: Readonly<Record<string, ModelReply["stop"]>> = {
  end_turn: "answer",
  stop_sequence: "answer",
  tool_use: "tools",
  refusal: "refused",
};

export function createClaude(options: OutsideOptions = {}): Model {
  return {
    async reply(key, { system, tools, messages, mayUseTools }) {
      const init = () => ({
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: CLAUDE_MODEL,
          max_tokens: 16_000,
          // The instructions, tools and earlier turns are read from the service's cache, which is quicker.
          cache_control: { type: "ephemeral" },
          thinking: { type: "adaptive" },
          output_config: { effort: "low" },
          system,
          tools,
          tool_choice: { type: mayUseTools ? "auto" : "none" },
          messages,
        }),
      });
      const res = await call("Claude", CLAUDE_URL, init, CLAUDE_TIMEOUT_MS, options);
      const body = (await res.json()) as { stop_reason?: string; content?: ModelReply["content"] };
      if (body.stop_reason === "model_context_window_exceeded") {
        throw new OutsideError("too-long", "Claude's context window is full");
      }
      return { stop: STOPS[body.stop_reason ?? ""] ?? "cut-off", content: body.content ?? [] };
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
      const res = await call("Groq", GROQ_URL, init, GROQ_TIMEOUT_MS, options);
      const body = (await res.json()) as { text?: unknown };
      return typeof body.text === "string" ? body.text.trim() : "";
    },
  };
}
