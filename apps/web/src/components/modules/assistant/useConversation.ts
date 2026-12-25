// One conversation with the assistant (A-30): each question goes to the API and advances a step per call, so the panel can
// say what is being looked up. The state lives with the header, so the panel can close and pages change under it.
import { ApiError, type RouteOutput } from "@senstosales/schemas";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useRef, useState } from "react";

import { api } from "../../../lib/api.ts";
import { useDownload } from "../../../lib/download.ts";
import { type Recording, startRecording } from "../../../lib/recorder.ts";
import { openAnswer, requestFile } from "./links.ts";

type Turn = RouteOutput<"assistant.ask">;
export type Answer = NonNullable<Turn["answer"]>;
export type OfferedFile = Answer["files"][number];

export interface Exchange {
  readonly id: number;
  readonly question: string;
  readonly state: "working" | "done" | "stopped" | "failed";
  /** What is being looked up, or why it stopped. */
  readonly note: string;
  readonly answer: Answer | null;
  /** The API has the question, so trying again goes on from where it failed. */
  readonly received: boolean;
}

/** The microphone: off, being turned on, listening, or turning the recording into text. */
export type MicState = "off" | "starting" | "listening" | "reading";

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : "Try again.");

export function useConversation() {
  const navigate = useNavigate();
  const downloads = useDownload();
  const [exchanges, setExchanges] = useState<readonly Exchange[]>([]);
  const [mic, setMic] = useState<MicState>("off");
  const micNow = useRef<MicState>("off");
  const [micProblem, setMicProblem] = useState("");
  const conversationId = useRef<string | null>(null);
  const recording = useRef<Recording | null>(null);
  /** The question or recording under way; what finishes for an earlier one is dropped. */
  const current = useRef(0);
  const lastId = useRef(0);
  const begin = useCallback((): number => {
    lastId.current += 1;
    current.current = lastId.current;
    return lastId.current;
  }, []);
  const turnMic = useCallback((state: MicState): void => {
    micNow.current = state;
    setMic(state);
  }, []);

  const change = (id: number, changes: Partial<Exchange>): void =>
    setExchanges((all) => all.map((one) => (one.id === id ? { ...one, ...changes } : one)));

  const download = (file: OfferedFile): Promise<void> =>
    downloads.run(`${file.file}-${"id" in file ? file.id : ""}`, file.label, () => requestFile(file));

  async function finish(answer: Answer): Promise<void> {
    if (answer.open !== null) await navigate(openAnswer(answer.open));
    // One after another: each may ask where to save.
    for (const file of answer.files) await download(file);
  }

  /** Follows a question from `first` until it is answered, stopped or fails. */
  async function follow(id: number, first: () => Promise<Turn>): Promise<void> {
    try {
      let turn = await first();
      while (current.current === id && turn.state === "working") {
        conversationId.current = turn.conversationId;
        change(id, { note: turn.note, answer: turn.answer, received: true });
        turn = await api.request("assistant.next", { params: { id: turn.conversationId } });
      }
      if (current.current !== id) return;
      conversationId.current = turn.conversationId;
      change(id, { state: turn.state, note: turn.note, answer: turn.answer, received: true });
      if (turn.answer !== null) await finish(turn.answer);
    } catch (error) {
      if (current.current !== id) return;
      // The app was started again meanwhile: the next question begins a new conversation.
      const ended = error instanceof ApiError && error.body.code === "conversation-not-found";
      if (ended) conversationId.current = null;
      change(id, { state: "failed", note: messageOf(error), ...(ended && { received: false }) });
    }
  }

  /** Turns the microphone off and forgets the recording. */
  const dropRecording = useCallback((): void => {
    recording.current?.cancel();
    recording.current = null;
    turnMic("off");
    setMicProblem("");
  }, [turnMic]);

  /**
   * A ref for the panel while it is open. When it goes away, by any button or by logging out, what is being said is given up,
   * so the microphone is never on unseen. A question being answered goes on.
   */
  const whileOpen = useCallback(
    (_panel: HTMLElement | null) => () => {
      if (micNow.current !== "off") begin();
      dropRecording();
    },
    [begin, dropRecording],
  );

  function ask(question: string, before = exchanges): void {
    const id = begin();
    dropRecording();
    // A question still being answered gives way to the new one.
    setExchanges((all) => [
      ...all.map((one) => (one.state === "working" ? { ...one, state: "stopped" as const, note: "Stopped." } : one)),
      { id, question, state: "working", note: "Thinking", answer: null, received: false },
    ]);
    // Until the first reply there is no conversation to go on with: "I meant May" then takes the question it corrects along.
    const unheard = conversationId.current === null ? before.filter((one) => !one.received) : [];
    const text = [...unheard.map((one) => one.question), question].join("\n");
    const body = { conversationId: conversationId.current, text };
    void follow(id, () => api.request("assistant.ask", { body }));
  }

  /** Tries a failed question again. */
  function retry(exchange: Exchange): void {
    const id = conversationId.current;
    if (id === null || !exchange.received) {
      const others = exchanges.filter((one) => one.id !== exchange.id);
      setExchanges(others);
      ask(exchange.question, others);
      return;
    }
    change(exchange.id, { state: "working", note: "Thinking" });
    dropRecording();
    current.current = exchange.id;
    void follow(exchange.id, () => api.request("assistant.next", { params: { id } }));
  }

  function stop(): void {
    begin();
    setExchanges((all) =>
      all.map((one) => (one.state === "working" ? { ...one, state: "stopped", note: "Stopped." } : one)),
    );
  }

  async function speak(): Promise<void> {
    stop();
    const id = current.current;
    setMicProblem("");
    turnMic("starting");
    try {
      const started = await startRecording(() => void endSpeaking());
      // The panel was closed, or something else was asked, while the microphone was being turned on.
      if (current.current !== id) return started.cancel();
      recording.current = started;
      turnMic("listening");
    } catch (error) {
      if (current.current !== id) return;
      turnMic("off");
      setMicProblem(messageOf(error));
    }
  }

  async function endSpeaking(): Promise<void> {
    const taken = recording.current;
    recording.current = null;
    if (taken === null) return;
    const id = begin();
    turnMic("reading");
    try {
      const { text } = await api.request("assistant.hear", { body: await taken.stop() });
      if (current.current !== id) return;
      if (text !== "") return ask(text);
      turnMic("off");
      setMicProblem("Nothing was heard. Speak close to the microphone and try again.");
    } catch (error) {
      if (current.current !== id) return;
      turnMic("off");
      setMicProblem(messageOf(error));
    }
  }

  function startAgain(): void {
    stop();
    dropRecording();
    conversationId.current = null;
    setExchanges([]);
  }

  return {
    exchanges,
    mic,
    micProblem,
    ask: (question: string): void => ask(question),
    retry,
    stop,
    speak: (): void => {
      void speak();
    },
    endSpeaking: (): void => {
      void endSpeaking();
    },
    whileOpen,
    startAgain,
    download: (file: OfferedFile): void => {
      void download(file);
    },
    downloading: downloads.busy !== null,
  };
}

export type Conversation = ReturnType<typeof useConversation>;
