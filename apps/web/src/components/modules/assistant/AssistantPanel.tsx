// The assistant's panel (A-30): ask by typing or speaking, and read the answers. It floats over the right side of the page
// without blocking it, so a record opened from an answer can be read beside it and nothing under it moves (C8). Full screen
// gives wide tables the whole page beside the sidebar; opening a record goes back to the side, or the record would be hidden.
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { type KeyboardEvent, useState } from "react";

import { apiQuery } from "../../../lib/api.ts";
import { cn } from "../../../lib/cn.ts";
import { FullScreen, Loading, Mic, Plus, Reset, Send, SideView, Stop, X } from "../../../lib/icons.ts";
import { Button, Textarea } from "../../common/index.ts";
import { AnswerView } from "./AnswerView.tsx";
import { type Conversation, type Exchange, useConversation } from "./useConversation.ts";

const EXAMPLES = [
  "Which orders are late?",
  "How much did we bill this month?",
  "Which challans are not billed yet?",
  "Kis item ka sabse zyada maal baki hai?",
];

/** Full screen keeps the questions, answers and box in one centred column, so lines stay easy to read. */
const COLUMN = "mx-auto w-full max-w-5xl";

export function AssistantPanel({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const visit = useLocation({ select: ({ state }) => state.__TSR_key });
  /** The visit full screen was chosen on: opening a page ends it. */
  const [fullOn, setFullOn] = useState<string | null>(null);
  const full = fullOn !== null && fullOn === visit;
  const conversation = useConversation();
  const status = useQuery(apiQuery("assistant.status"));
  const ready = status.data?.claudeKeySaved === true;
  const missing = status.data?.claudeKeySaved === false;

  return (
    <section
      ref={open ? conversation.whileOpen : null}
      aria-label="Ask about your work"
      hidden={!open}
      className={cn(
        "fixed top-[var(--header-height)] right-0 bottom-0 z-40 flex-col bg-surface text-left",
        full ? "left-[var(--sidebar-width)]" : "w-[480px] max-w-full border-l border-border shadow-xl",
        open && "flex",
      )}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2">
        <h2 className="role-section-title">Assistant</h2>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => setFullOn(full ? null : (visit ?? null))}>
            {full ? <SideView aria-hidden /> : <FullScreen aria-hidden />}
            {full ? "Side view" : "Full screen"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={conversation.exchanges.length === 0}
            onClick={conversation.startAgain}
          >
            <Plus aria-hidden />
            New
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X aria-hidden />
            Close
          </Button>
        </div>
      </div>
      {/* The scrollbar's 6px come out of the right padding, so the answers and the question box share their edges. */}
      <div className="min-h-0 flex-1 overflow-y-auto py-4 pr-2.5 pl-4 [container-type:size] [scrollbar-gutter:stable]">
        <div className={cn(full && COLUMN)}>
          {conversation.exchanges.length === 0 ? (
            <Start ready={ready} missing={missing} onAsk={conversation.ask} />
          ) : (
            <ol className="space-y-6">
              {conversation.exchanges.map((exchange) => (
                <ExchangeView
                  key={exchange.id}
                  exchange={exchange}
                  conversation={conversation}
                  onOpen={() => setFullOn(null)}
                />
              ))}
            </ol>
          )}
        </div>
      </div>
      <Composer
        full={full}
        onEscape={full ? () => setFullOn(null) : onClose}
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

/** Brings a new question to the top of the panel once, as it appears; the last one is as tall as the panel to allow it. */
const bringUp = (item: HTMLLIElement | null): void => item?.scrollIntoView?.({ block: "start" });

type ExchangeProps = { exchange: Exchange; conversation: Conversation; onOpen: () => void };

function ExchangeView({ exchange, conversation, onOpen }: Readonly<ExchangeProps>) {
  const { question, state, note, answer } = exchange;
  return (
    <li ref={bringUp} className="scroll-mt-4 space-y-3 last:min-h-[calc(100cqh-2rem)]">
      <p className="ml-8 w-fit max-w-full justify-self-end break-words rounded-md bg-primary-subtle px-3 py-2 role-body-text">
        {question}
      </p>
      {/* Read out by a screen reader as it changes; the tables and buttons are not. */}
      <output className="block">
        {state === "working" && (
          <span className="flex items-center gap-2 role-helper-text">
            <Loading className="size-4 shrink-0 animate-spin" aria-hidden />
            {note}
          </span>
        )}
        {state === "stopped" && <span className="role-helper-text">{note}</span>}
        {state === "failed" && <span className="text-error role-body-text-sm">{note}</span>}
        {state === "done" && answer !== null && (
          <span className="whitespace-pre-line break-words role-body-text">{answer.text}</span>
        )}
      </output>
      {answer !== null && (
        <AnswerView
          answer={answer}
          downloading={conversation.downloading}
          onDownload={conversation.download}
          onOpen={onOpen}
        />
      )}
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
  listening: "Done",
  reading: "Speak",
} as const satisfies Record<Conversation["mic"], string>;

/** What the microphone is doing or why it did not work, over the end of the answers so the box stays where it is (C8). */
function MicLine({ mic, micProblem }: Readonly<Pick<Conversation, "mic" | "micProblem">>) {
  const words = { off: micProblem, starting: "Turning the microphone on...", reading: "Reading what you said..." };
  const line = mic === "listening" ? "Listening. Press Done when you finish." : words[mic];
  return (
    <output
      className={cn(
        "absolute inset-x-0 bottom-full block bg-surface",
        line !== "" && "border-t border-border px-4 py-2",
        mic === "off" ? "text-error role-body-text-sm" : "role-helper-text",
      )}
    >
      {line}
    </output>
  );
}

/** Puts the cursor in the question each time the panel opens. */
const takeCursor = (box: HTMLTextAreaElement | null): void => box?.focus();

type ComposerProps = {
  conversation: Conversation;
  full: boolean;
  onEscape: () => void;
  open: boolean;
  ready: boolean;
  missing: boolean;
  canSpeak: boolean;
};

/** Where a question is typed or spoken. Enter asks; Shift with Enter starts a new line. */
function Composer({ conversation, full, onEscape, open, ready, missing, canSpeak }: Readonly<ComposerProps>) {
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
    if (e.key === "Escape") onEscape();
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send();
  };
  return (
    <form
      className="relative shrink-0 border-t border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <MicLine mic={mic} micProblem={conversation.micProblem} />
      <div className={cn("space-y-4", full && COLUMN)}>
        <Textarea
          ref={open ? takeCursor : null}
          aria-label="Your question"
          placeholder={canSpeak ? "Type here, or press Speak" : "Type your question"}
          value={text}
          disabled={missing}
          className="block min-h-16 resize-none"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="flex items-center justify-between gap-3">
          <Button
            variant={mic === "listening" ? "destructive" : "outline"}
            className="w-24"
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
      </div>
    </form>
  );
}
