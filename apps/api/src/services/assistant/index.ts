// The assistant (A-30, INV-121..INV-123): questions typed or spoken, answered from the app's data. A question advances one
// step per call — one reply from the model and the lookups it asks for — so the screen can say what is happening and a
// failed step can be tried again. It only reads. Conversations live in memory and end with the app.
import type { IsoDate } from "@senstosales/domain";
import type { RouteOutput } from "@senstosales/schemas";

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
import { newestDates } from "../../repositories/assistant.ts";
import { xlsxFile } from "../exports.ts";
import type { ServiceDeps } from "../index.ts";
import { dayNote, INSTRUCTIONS } from "./prompt.ts";
import { workbook } from "./results.ts";
import { assistantTools, type Desk, emptyAnswer, type RecordReaders } from "./tools.ts";
import { filledIn, indianAmounts, unknownAmounts } from "./words.ts";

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
  /** The last note about today that the model was given. */
  told: string;
  desk: Desk;
  messages: readonly Message[];
  /** Steps taken for the question being answered. */
  steps: number;
  /** A question is waiting for its answer. */
  waiting: boolean;
  /** An answer to this question had an amount no result has; asked to check once, no more. */
  checked: boolean;
  /** The step in progress; the next call waits for it. */
  last: Promise<unknown>;
  /** Ends the step in progress, when a new question makes it useless. */
  running: AbortController | null;
  /** How many questions were asked: one still waiting its turn is skipped once another comes. */
  asked: number;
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
  stopped: () => "Stopped.",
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

/** All the model was given to answer from: the questions and what the tools found. */
const givenTo = (messages: readonly Message[]): string =>
  messages
    .filter((message) => message.role === "user")
    .flatMap(({ content }) => content.map((block) => (block.type === "text" ? block.text : block.content)))
    .join("\n");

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
    if (error.problem !== "stopped") {
      logger.warn({ service, problem: error.problem, reason: error.message }, "assistant call failed");
    }
    return PROBLEMS[error.problem](SERVICE_NAMES[service]);
  }

  function start(today: IsoDate): Conversation {
    const conversation: Conversation = {
      id: newId(),
      told: "",
      desk: { today, results: new Map(), answer: emptyAnswer(), draft: null },
      messages: [],
      steps: 0,
      waiting: false,
      checked: false,
      last: Promise.resolve(),
      running: null,
      asked: 0,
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

  function turn(conversation: Conversation, state: Turn["state"], note: string): Turn {
    const { answer } = conversation.desk;
    // A table is ready before the words are: the person can read it meanwhile.
    const early = answer.blocks.length > 0 ? { ...emptyAnswer(), blocks: answer.blocks } : null;
    return { conversationId: conversation.id, state, note, answer: state === "done" ? answer : early };
  }

  function done(conversation: Conversation, words: string): Turn {
    conversation.desk.answer.text = words;
    conversation.waiting = false;
    return turn(conversation, "done", "");
  }

  /** The model's own words as the answer, unless they hold an amount it was never given: it then looks once more. */
  function answered(conversation: Conversation, words: string): Turn {
    const strange = unknownAmounts(words, givenTo(conversation.messages));
    if (strange.length === 0 || conversation.checked || conversation.steps >= MAX_STEPS - 1) {
      return done(conversation, words || "I could not find an answer. Ask in another way.");
    }
    conversation.checked = true;
    conversation.steps += 1;
    const text = `(From the app: no result has ${strange.join(", ")}. The person has not seen your answer. Take every amount as a result shows it, or ask \`query\` for it, and write the whole answer again.)`;
    conversation.messages = withUser(conversation.messages, [{ type: "text", text }]);
    return turn(conversation, "working", "Checking the figures");
  }

  /** One reply from the model and the lookups it asks for. What it replied is kept only once the step is whole. */
  async function step(conversation: Conversation, signal: AbortSignal): Promise<Turn> {
    const key = await keyOf("claude");
    const { messages } = conversation;
    let reply;
    try {
      const mayUseTools = conversation.steps < MAX_STEPS - 1;
      reply = await model.reply(key, { system: INSTRUCTIONS, tools: tools.specs, messages, mayUseTools, signal });
    } catch (error) {
      return turn(conversation, "failed", explained("claude", error));
    }
    if (reply.stop === "refused") return turn(conversation, "failed", "I cannot help with that. Ask in another way.");
    if (reply.stop === "cut-off") return turn(conversation, "failed", PROBLEMS.other(""));
    const said = { role: "assistant", content: reply.content } as const;
    const calls = reply.stop === "tools" ? reply.content.filter(isCall) : [];
    const text = reply.content.filter(isText).map((block) => block.text);
    const words = indianAmounts(text.join("\n").trim());
    if (calls.length === 0) {
      // An empty reply cannot be sent back as part of the conversation.
      if (reply.content.length > 0) conversation.messages = [...messages, said];
      return answered(conversation, words);
    }
    // On a copy: a fault part way leaves nothing behind for the next try to add again.
    const { today, results: found, answer } = conversation.desk;
    const desk: Desk = { today, results: new Map(found), answer: structuredClone(answer), draft: null };
    const results: ToolResult[] = [];
    // One after another, since each names its result after the ones before it.
    for (const call of calls) results.push(await tools.run(call, desk));
    conversation.desk = desk;
    conversation.messages = withUser([...messages, said], results);
    conversation.steps += 1;
    if (results.some((result) => result.is_error)) return turn(conversation, "working", tools.note(calls.at(-1)!));
    const lookups = calls.filter((call) => !tools.finishes(call)).length;
    // Words with only finishing calls are the whole answer: another reply would add a wait and nothing else.
    if (lookups === 0 && words !== "") return answered(conversation, words);
    return (lookups === 1 && toldAlready(conversation)) || turn(conversation, "working", tools.note(calls.at(-1)!));
  }

  /** The answer the model wrote with its only lookup, filled in; null when it must look at the result first. */
  function toldAlready(conversation: Conversation): Turn | null {
    const { draft } = conversation.desk;
    if (draft === null) return null;
    // What was given before this lookup and its own filters: a number the draft adds to those is a guess.
    const { where, limit } = draft.question;
    const known = [givenTo(conversation.messages.slice(0, -1)), JSON.stringify({ where, limit })].join("\n");
    const text = filledIn(draft.say, draft.table, known);
    if (text === null) return null;
    conversation.messages = [...conversation.messages, { role: "assistant", content: [{ type: "text", text }] }];
    return done(conversation, text);
  }

  /** Runs `work` after the conversation's step in progress, if any: two at once would tangle the messages. */
  function inTurn(conversation: Conversation, work: (signal: AbortSignal) => Promise<Turn>): Promise<Turn> {
    const run = conversation.last.then(() => {
      conversation.running = new AbortController();
      return work(conversation.running.signal);
    });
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
      conversation.running?.abort();
      conversation.asked += 1;
      const mine = conversation.asked;
      return inTurn(conversation, async (signal) => {
        const today = clock.today();
        const note = dayNote(today, await newestDates(db));
        const news = note === conversation.told ? [] : [note];
        conversation.told = note;
        conversation.messages = withUser(
          conversation.messages,
          [...news, text].map((one) => ({ type: "text", text: one })),
        );
        conversation.steps = 0;
        conversation.waiting = true;
        conversation.checked = false;
        conversation.desk = { ...conversation.desk, today, answer: emptyAnswer() };
        if (mine !== conversation.asked) return turn(conversation, "failed", PROBLEMS.stopped(""));
        return step(conversation, signal);
      });
    },

    /** Goes on with the question, or tries its failed step again. */
    next(id: string): Promise<Turn> {
      const conversation = conversationOf(id);
      // Nothing is waiting once the model has answered: asked again, the answer is the same.
      return inTurn(conversation, async (signal) =>
        conversation.waiting ? step(conversation, signal) : turn(conversation, "done", ""),
      );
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
