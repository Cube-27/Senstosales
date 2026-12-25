// The assistant's panel (A-30): ask by typing or speaking, and read the answers. It floats over the right side of the page
// without blocking it, so a record opened from an answer can be read beside it and nothing under it moves (C8).
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type KeyboardEvent, useState } from "react";

import { apiQuery } from "../../../lib/api.ts";
import { cn } from "../../../lib/cn.ts";
import { Loading, Mic, Plus, Reset, Send, Stop, X } from "../../../lib/icons.ts";
import { Button, Textarea } from "../../common/index.ts";
import { AnswerView } from "./AnswerView.tsx";
import { type Conversation, type Exchange, useConversation } from "./useConversation.ts";

const EXAMPLES = [
  "Which orders are late?",
  "How much did we bill this month?",
  "Which challans are not billed yet?",
  "Kis item ka sabse zyada maal baki hai?",
];

export function AssistantPanel({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const conversation = useConversation();
  const status = useQuery(apiQuery("assistant.status"));
  const ready = status.data?.claudeKeySaved === true;
  const missing = status.data?.claudeKeySaved === false;

  const close = (): void => {
    conversation.cancelSpeaking();
    onClose();
  };
  return (
    <section
      aria-label="Ask about your work"
      hidden={!open}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      className={cn(
        "fixed top-[var(--header-height)] right-0 bottom-0 z-40 w-[480px] max-w-full flex-col border-l border-border bg-surface text-left shadow-xl",
        open && "flex",
      )}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2">
        <h2 className="role-section-title">Ask about your work</h2>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={conversation.exchanges.length === 0}
            onClick={conversation.startAgain}
          >
            <Plus aria-hidden />
            New
          </Button>
          <Button variant="ghost" size="sm" onClick={close}>
            <X aria-hidden />
            Close
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {conversation.exchanges.length === 0 ? (
          <Start ready={ready} missing={missing} onAsk={conversation.ask} />
        ) : (
          <ol className="space-y-6">
            {conversation.exchanges.map((exchange) => (
              <ExchangeView key={exchange.id} exchange={exchange} conversation={conversation} />
            ))}
          </ol>
        )}
      </div>
      <Composer
        open={open}
        conversation={conversation}
        ready={ready}
        missing={missing}
        canSpeak={ready && status.data?.groqKeySaved === true}
      />
    </section>
  );
}

/** Before the first question: what it can do, or the key it needs. */
function Start(props: Readonly<{ ready: boolean; missing: boolean; onAsk: (question: string) => void }>) {
  if (props.missing) {
    return (
      <div className="space-y-3">
        <p className="role-body-text">The assistant needs a Claude key before it can answer.</p>
        <Button asChild variant="outline" size="sm">
          <Link to="/settings">Open Settings</Link>
        </Button>
        <p className="role-helper-text">Then choose Assistant and save the key.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="role-body-text">
        Ask anything about your orders, challans, invoices and receipts, in English or Hindi. It can also give you the
        Excel files. It cannot change anything.
      </p>
      <div className="flex flex-col items-start gap-2">
        {EXAMPLES.map((example) => (
          <Button
            key={example}
            variant="outline"
            size="sm"
            disabled={!props.ready}
            onClick={() => props.onAsk(example)}
          >
            {example}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Brings a new question to the top of the panel once, as it appears. */
const bringUp = (item: HTMLLIElement | null): void => item?.scrollIntoView?.({ block: "start" });

function ExchangeView({ exchange, conversation }: Readonly<{ exchange: Exchange; conversation: Conversation }>) {
  const { question, state, note, answer } = exchange;
  return (
    <li ref={bringUp} className="scroll-mt-4 space-y-3">
      <p className="ml-8 w-fit max-w-full justify-self-end break-words rounded-md bg-primary-subtle px-3 py-2 role-body-text">
        {question}
      </p>
      <div role="status" className="space-y-3">
        {state === "working" && (
          <p className="flex items-center gap-2 text-muted role-body-text-sm">
            <Loading className="size-4 shrink-0 animate-spin" aria-hidden />
            {note}
          </p>
        )}
        {state === "stopped" && <p className="text-muted role-body-text-sm">{note}</p>}
        {state === "failed" && <p className="text-error role-body-text-sm">{note}</p>}
        {answer !== null && (
          <AnswerView answer={answer} downloading={conversation.downloading} onDownload={conversation.download} />
        )}
      </div>
      {state === "failed" && exchange === conversation.exchanges.at(-1) && (
        <Button variant="outline" size="sm" onClick={() => conversation.retry(exchange)}>
          <Reset aria-hidden />
          Try again
        </Button>
      )}
    </li>
  );
}

const MIC_WORDS = {
  off: "Speak",
  starting: "Speak",
  listening: "Done speaking",
  reading: "Speak",
} as const satisfies Record<Conversation["mic"], string>;

/** The line over the buttons: what the microphone is doing or why it did not work. Its place is always kept (C8). */
function MicLine({ mic, micProblem }: Pick<Conversation, "mic" | "micProblem">) {
  const words = { off: micProblem, starting: "Turning the microphone on...", reading: "Reading what you said..." };
  return (
    <p role="status" className={cn("min-h-5 role-body-text-sm", mic === "off" ? "text-error" : "text-muted")}>
      {mic === "listening" ? "Listening. Press Done speaking when you finish." : words[mic]}
    </p>
  );
}

/** Puts the cursor in the question each time the panel opens. */
const takeCursor = (box: HTMLTextAreaElement | null): void => box?.focus();

type ComposerProps = { conversation: Conversation; open: boolean; ready: boolean; missing: boolean; canSpeak: boolean };

/** Where a question is typed or spoken. Enter asks; Shift with Enter starts a new line. */
function Composer({ conversation, open, ready, missing, canSpeak }: Readonly<ComposerProps>) {
  const { mic } = conversation;
  const [text, setText] = useState("");
  const working = conversation.exchanges.at(-1)?.state === "working";

  const send = (): void => {
    const question = text.trim();
    if (question === "" || !ready) return;
    setText("");
    conversation.ask(question);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send();
  };
  return (
    <form
      className="shrink-0 space-y-2 border-t border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <Textarea
        ref={open ? takeCursor : null}
        aria-label="Your question"
        placeholder={canSpeak ? "Type here, or press Speak" : "Type your question"}
        value={text}
        disabled={missing}
        className="min-h-16 resize-none"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <MicLine mic={mic} micProblem={conversation.micProblem} />
      <div className="flex items-center justify-between gap-3">
        <Button
          variant={mic === "listening" ? "destructive" : "outline"}
          className="w-44"
          type="button"
          disabled={!canSpeak}
          loading={mic === "starting" || mic === "reading"}
          onClick={mic === "listening" ? conversation.endSpeaking : conversation.speak}
        >
          {mic === "listening" && <Stop aria-hidden />}
          {mic === "off" && <Mic aria-hidden />}
          {MIC_WORDS[mic]}
        </Button>
        {working ? (
          <Button type="button" variant="outline" className="w-24" onClick={conversation.stop}>
            <Stop aria-hidden />
            Stop
          </Button>
        ) : (
          <Button type="submit" className="w-24" disabled={!ready || text.trim() === ""}>
            <Send aria-hidden />
            Ask
          </Button>
        )}
      </div>
    </form>
  );
}
