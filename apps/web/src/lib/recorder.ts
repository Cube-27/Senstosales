// The microphone, for the assistant (A-30): one recording at a time, started and stopped by the user. The sound stays in
// memory until it is sent to be turned into text.

export interface Clip {
  /** The recording in base64, as the API takes it. */
  readonly audio: string;
  readonly type: string;
}

export interface Recording {
  /** Ends the recording and gives what was said; the microphone is off again. */
  stop(): Promise<Clip>;
  /** Ends it and forgets it. */
  cancel(): void;
}

/** Speech needs no more, and a minute stays under 250 KB. */
const BITS_PER_SECOND = 32_000;
/** A question takes seconds; a recording left on by mistake ends by itself. */
const LONGEST_MS = 60_000;

const BLOCKED =
  "The microphone is blocked. Open Windows Settings, then Privacy, then Microphone, and let desktop apps use it.";
const IN_USE = "Another program is using the microphone. Close it and try again.";
const MISSING = "No microphone was found. Connect one and try again.";

/** Base64 without the `data:` prefix. */
function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve((reader.result as string).replace(/^[^,]*,/, "")));
    reader.addEventListener("error", () => reject(new Error("The recording could not be read. Try again.")));
    reader.readAsDataURL(blob);
  });
}

function reasonFor(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return BLOCKED;
  return name === "NotReadableError" ? IN_USE : MISSING;
}

function release(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

/** Turns the microphone on. `onLimit` runs when the longest recording is reached: the caller then stops it. */
export async function startRecording(onLimit: () => void): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    throw new Error(reasonFor(error), { cause: error });
  }
  try {
    return record(stream, onLimit);
  } catch (error) {
    // The microphone is on by now, and nothing else would turn it off.
    release(stream);
    throw new Error("The microphone did not start. Try again.", { cause: error });
  }
}

function record(stream: MediaStream, onLimit: () => void): Recording {
  const recorder = new MediaRecorder(stream, { audioBitsPerSecond: BITS_PER_SECOND });
  const parts: Blob[] = [];
  recorder.addEventListener("dataavailable", ({ data }) => parts.push(data));
  const ended = new Promise<void>((resolve) => recorder.addEventListener("stop", () => resolve(), { once: true }));
  const limit = setTimeout(onLimit, LONGEST_MS);
  const off = (): void => {
    clearTimeout(limit);
    if (recorder.state !== "inactive") recorder.stop();
    release(stream);
  };
  recorder.start();
  return {
    async stop() {
      off();
      await ended;
      const type = recorder.mimeType || "audio/webm";
      return { audio: await toBase64(new Blob(parts, { type })), type };
    },
    cancel: off,
  };
}
