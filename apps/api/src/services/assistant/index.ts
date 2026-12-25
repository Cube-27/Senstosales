// The assistant (A-30, INV-121..INV-123): questions typed or spoken, answered from the app's data. A question advances one
// step per call — one reply from the model and the lookups it asks for — so the screen can say what is happening and a
// failed step can be tried again. It only reads. Conversations live in memory and end with the app.
import type { IsoDate } from "@senstosales/domain";
import { fmtCount, type RouteOutput } from "@senstosales/schemas";

import { ConflictError, NotFoundError, OperationFailedError } from "../../errors.ts";
import { newId } from "../../ids.ts";
import {
  type Message,
  type Model,
  OutsideError,
  type OutsideProblem,
  type Recording,
  type Speech,
  type TextBlock,
  type ToolCall,
  type ToolResult,
} from "../../ports/assistant.ts";
import type { Logger } from "../../ports/logger.ts";
import type { SecretName, Secrets } from "../../ports/secrets.ts";
import { xlsxFile } from "../exports.ts";
import type { ServiceDeps } from "../index.ts";
import { instructions } from "./prompt.ts";
import { workbook } from "./results.ts";
import { assistantTools, type Desk, emptyAnswer, type RecordReaders } from "./tools.ts";

type Turn = RouteOutput<"assistant.ask">;

/** The outside services, where the runtime has them. */
export interface AssistantDeps {
  readonly model: Model;
  readonly speech: Speech;
  /** Takes the outside service's own words when a call fails; the user reads plain ones. */
  readonly logger: Logger;
}

interface Conversation {
  readonly id: string;
  /** Fixed when it starts: the instructions must not change under a conversation. */
  readonly system: string;
  desk: Desk;
  messages: readonly Message[];
  /** Steps taken for the question being answered. */
  steps: number;
  /** A question is waiting for its answer. */
  waiting: boolean;
  /** The step in progress; the next call waits for it. */
  last: Promise<unknown>;
}

/** The most steps one question may take; the last one must answer with what it has. */
const MAX_STEPS = 12;
/** Conversations kept, newest last: a page left open keeps its own, and old ones make room. */
const MAX_CONVERSATIONS = 10;

const KEY_NAMES = { claude: "claude-key", groq: "groq-key" } as const satisfies Record<string, SecretName>;
type Service = keyof typeof KEY_NAMES;
const SERVICE_NAMES = { claude: "Claude", groq: "Groq" } as const satisfies Record<Service, string>;

const PROBLEMS: Readonly<Record<OutsideProblem, (name: string) => string>> = {
  key: (name) => `The ${name} key is not accepted. Check it in Settings.`,
  billing: (name) => `The ${name} account has no credit left. Add credit on the ${name} website.`,
  limit: (name) => `${name} is getting too many requests. Wait a minute and try again.`,
  busy: (name) => `${name} is busy just now. Try again.`,
  offline: () => "No internet. Check the connection and try again.",
  "too-long": () => "This conversation has become too long. Start a new one.",
  other: () => "The assistant could not answer. Try again.",
};

const isCall = (block: { readonly type: string }): block is ToolCall => block.type === "tool_use";
const isText = (block: { readonly type: string }): block is TextBlock => block.type === "text";

/** Adds to the conversation as the user; a question asked after a stopped one joins it, since turns must alternate. */
function withUser(messages: readonly Message[], content: readonly (TextBlock | ToolResult)[]): readonly Message[] {
  const last = messages.at(-1);
  if (last?.role !== "user") return [...messages, { role: "user", content }];
  return [...messages.slice(0, -1), { role: "user", content: [...last.content, ...content] }];
}

/** `₹20,716,752.85` -> `₹2,07,16,752.85`: the model at times groups an amount's digits the Western way. */
const indianAmounts = (text: string): string =>
  text.replaceAll(/₹\s?(\d[\d,]*\d)/g, (_, digits: string) => `₹${fmtCount(Number(digits.replaceAll(",", "")))}`);

export function assistantService({
  db,
  clock,
  secrets,
  records,
  model,
  speech,
  logger,
}: Pick<ServiceDeps, "db" | "clock"> & AssistantDeps & { secrets: Secrets; records: RecordReaders }) {
  const tools = assistantTools({ db, records });
  const conversations = new Map<string, Conversation>();

  async function keyOf(service: Service): Promise<string> {
    const key = await secrets.get(KEY_NAMES[service]);
    if (key === null) {
      throw new ConflictError("assistant-key-missing", `Save the ${SERVICE_NAMES[service]} key in Settings first.`);
    }
    return key;
  }

  /** The plain message for a failed outside call; anything else is a fault of ours and goes on. */
  function explained(service: Service, error: unknown): string {
    if (!(error instanceof OutsideError)) throw error;
    logger.warn({ service, problem: error.problem, reason: error.message }, "assistant call failed");
    return PROBLEMS[error.problem](SERVICE_NAMES[service]);
  }

  function start(today: IsoDate): Conversation {
    const conversation: Conversation = {
      id: newId(),
      system: instructions(today),
      desk: { today, results: new Map(), answer: emptyAnswer() },
      messages: [],
      steps: 0,
      waiting: false,
      last: Promise.resolve(),
    };
    conversations.set(conversation.id, conversation);
    const [oldest] = conversations.keys();
    if (conversations.size > MAX_CONVERSATIONS && oldest !== undefined) conversations.delete(oldest);
    return conversation;
  }

  function conversationOf(id: string): Conversation {
    const conversation = conversations.get(id);
    if (conversation === undefined) {
      throw new NotFoundError("conversation-not-found", "This conversation has ended. Ask again to start a new one.");
    }
    return conversation;
  }

  const turn = (conversation: Conversation, state: Turn["state"], note: string): Turn => ({
    conversationId: conversation.id,
    state,
    note,
    answer: state === "done" ? conversation.desk.answer : null,
  });

  /** One reply from the model and the lookups it asks for. What it replied is kept only once the step is whole. */
  async function step(conversation: Conversation): Promise<Turn> {
    const key = await keyOf("claude");
    const { system, messages } = conversation;
    let reply;
    try {
      const mayUseTools = conversation.steps < MAX_STEPS - 1;
      reply = await model.reply(key, { system, tools: tools.specs, messages, mayUseTools });
    } catch (error) {
      return turn(conversation, "failed", explained("claude", error));
    }
    if (reply.stop === "refused") return turn(conversation, "failed", "I cannot help with that. Ask in another way.");
    if (reply.stop === "cut-off") return turn(conversation, "failed", PROBLEMS.other(""));
    const said = { role: "assistant", content: reply.content } as const;
    const calls = reply.stop === "tools" ? reply.content.filter(isCall) : [];
    const text = reply.content.filter(isText).map((block) => block.text);
    const words = indianAmounts(text.join("\n").trim());
    const done = () => {
      conversation.desk.answer.text = words || "I could not find an answer. Ask in another way.";
      conversation.waiting = false;
      return turn(conversation, "done", "");
    };
    if (calls.length === 0) {
      // An empty reply cannot be sent back as part of the conversation.
      if (reply.content.length > 0) conversation.messages = [...messages, said];
      return done();
    }
    // On a copy: a fault part way leaves nothing behind for the next try to add again.
    const { today, results: found, answer } = conversation.desk;
    const desk: Desk = { today, results: new Map(found), answer: structuredClone(answer) };
    const results: ToolResult[] = [];
    // One after another, since each names its result after the ones before it.
    for (const call of calls) results.push(await tools.run(call, desk));
    conversation.desk = desk;
    conversation.messages = withUser([...messages, said], results);
    conversation.steps += 1;
    // Words with only finishing calls are the whole answer: another reply would add a wait and nothing else.
    if (words !== "" && calls.every(tools.finishes) && results.every((result) => !result.is_error)) return done();
    return turn(conversation, "working", tools.note(calls.at(-1)!));
  }

  /** Runs `work` after the conversation's step in progress, if any: two at once would tangle the messages. */
  function inTurn(conversation: Conversation, work: () => Promise<Turn>): Promise<Turn> {
    const run = conversation.last.then(work);
    conversation.last = run.catch(() => {});
    return run;
  }

  const status = async () => ({
    claudeKeySaved: (await secrets.get("claude-key")) !== null,
    groqKeySaved: (await secrets.get("groq-key")) !== null,
  });

  return {
    status,

    async setKeys({ claudeKey, groqKey }: { claudeKey?: string | undefined; groqKey?: string | undefined }) {
      const values = {
        ...(claudeKey !== undefined && { "claude-key": claudeKey }),
        ...(groqKey !== undefined && { "groq-key": groqKey }),
      };
      if (Object.keys(values).length > 0) await secrets.set(values);
      return status();
    },

    async clearKeys() {
      await secrets.clear(Object.values(KEY_NAMES));
      return status();
    },

    /** What a recording says, for the user to see as their question. */
    async hear(recording: Recording): Promise<{ text: string }> {
      const key = await keyOf("groq");
      try {
        return { text: await speech.transcribe(key, recording) };
      } catch (error) {
        throw new OperationFailedError("not-heard", explained("groq", error));
      }
    },

    async ask({ conversationId, text }: { conversationId: string | null; text: string }): Promise<Turn> {
      // Refused before a conversation starts, so a missing key leaves nothing behind.
      await keyOf("claude");
      const conversation = conversationId === null ? start(clock.today()) : conversationOf(conversationId);
      return inTurn(conversation, () => {
        conversation.messages = withUser(conversation.messages, [{ type: "text", text }]);
        conversation.steps = 0;
        conversation.waiting = true;
        conversation.desk.answer = emptyAnswer();
        return step(conversation);
      });
    },

    /** Goes on with the question, or tries its failed step again. */
    next(id: string): Promise<Turn> {
      const conversation = conversationOf(id);
      return inTurn(conversation, () => {
        // Nothing is waiting once the model has answered: asked again, the answer is the same.
        return conversation.waiting ? step(conversation) : Promise.resolve(turn(conversation, "done", ""));
      });
    },

    /** A result as Excel, whole, in the lists' layout. */
    resultExcel(id: string) {
      for (const { desk } of conversations.values()) {
        for (const result of desk.results.values()) {
          if (result.id !== id) continue;
          const { fileName, sheet, rows } = workbook(result.table, result.title);
          return xlsxFile({ sheet, fileName: () => fileName }, rows());
        }
      }
      throw new NotFoundError("result-not-found", "This list is no longer kept. Ask again to get it.");
    },
  };
}

export type AssistantService = ReturnType<typeof assistantService>;
