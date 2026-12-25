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

const BLOCKED = "The microphone is blocked. Allow it for this app and try again.";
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

/** Turns the microphone on. `onLimit` runs when the longest recording is reached: the caller then stops it. */
export async function startRecording(onLimit: () => void): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    const blocked = error instanceof DOMException && error.name === "NotAllowedError";
    throw new Error(blocked ? BLOCKED : MISSING, { cause: error });
  }
  const recorder = new MediaRecorder(stream, { audioBitsPerSecond: BITS_PER_SECOND });
  const parts: Blob[] = [];
  recorder.addEventListener("dataavailable", ({ data }) => parts.push(data));
  const ended = new Promise<void>((resolve) => recorder.addEventListener("stop", () => resolve(), { once: true }));
  const limit = setTimeout(onLimit, LONGEST_MS);
  const off = (): void => {
    clearTimeout(limit);
    if (recorder.state !== "inactive") recorder.stop();
    for (const track of stream.getTracks()) track.stop();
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
