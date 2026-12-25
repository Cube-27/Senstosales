// The Speech and Model ports (ARCHITECTURE §4.1, A-30): the two outside services the assistant uses. Speech turns a
// recording into text; Model takes a conversation one step further. Each call carries the owner's saved key, which
// never appears in an error (INV-81).

/** Why an outside service gave no answer, for the plain message the user reads. */
export type OutsideProblem = "key" | "billing" | "limit" | "busy" | "offline" | "too-long" | "stopped" | "other";

export class OutsideError extends Error {
  readonly problem: OutsideProblem;

  constructor(problem: OutsideProblem, message: string) {
    super(message);
    this.name = "OutsideError";
    this.problem = problem;
  }
}

export interface Recording {
  readonly bytes: Uint8Array;
  /** Its media type, as the browser recorded it. */
  readonly type: string;
}

export interface Speech {
  /** What was said, in Roman letters. */
  transcribe(key: string, recording: Recording): Promise<string>;
}

export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly input_schema: Readonly<Record<string, unknown>>;
}

export interface TextBlock {
  readonly type: "text";
  readonly text: string;
}

export interface ToolCall {
  readonly type: "tool_use";
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
}

export interface ToolResult {
  readonly type: "tool_result";
  readonly tool_use_id: string;
  readonly content: string;
  readonly is_error?: boolean;
}

/** The model's own notes, which go back to it unread and unchanged. */
export interface ModelNotes {
  readonly type: "thinking" | "redacted_thinking";
}

export type ReplyBlock = TextBlock | ToolCall | ModelNotes;

export type Message =
  | { readonly role: "user"; readonly content: readonly (TextBlock | ToolResult)[] }
  | { readonly role: "assistant"; readonly content: readonly ReplyBlock[] };

export interface ModelRequest {
  readonly system: string;
  readonly tools: readonly ToolSpec[];
  readonly messages: readonly Message[];
  /** False on a question's last step: the model must answer with what it has. */
  readonly mayUseTools: boolean;
  /** Ends the call when the question is given up; the problem is then `stopped`. */
  readonly signal: AbortSignal;
}

export interface ModelReply {
  /** `tools` asks for its tool calls to be run; a `cut-off` or `refused` reply must not be used. */
  readonly stop: "answer" | "tools" | "cut-off" | "refused";
  readonly content: readonly ReplyBlock[];
}

export interface Model {
  reply(key: string, request: ModelRequest): Promise<ModelReply>;
}
