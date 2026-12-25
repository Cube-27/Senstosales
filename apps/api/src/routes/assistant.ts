// The assistant's routes (A-30). The key routes answer only which keys are saved (INV-81).
import type { Handlers } from "../app.ts";
import type { AssistantService } from "../services/assistant/index.ts";

type AssistantRoute =
  | "assistant.status"
  | "assistant.setKeys"
  | "assistant.clearKeys"
  | "assistant.hear"
  | "assistant.ask"
  | "assistant.next"
  | "assistant.resultExcel";

export const assistantRoutes = (assistant: AssistantService): Required<Pick<Handlers, AssistantRoute>> => ({
  "assistant.status": () => assistant.status(),
  "assistant.setKeys": ({ body }) => assistant.setKeys(body),
  "assistant.clearKeys": () => assistant.clearKeys(),
  "assistant.hear": ({ body: { audio, type } }) =>
    assistant.hear({ bytes: Uint8Array.from(atob(audio), (ch) => ch.codePointAt(0)!), type }),
  "assistant.ask": ({ body }) => assistant.ask(body),
  "assistant.next": ({ params: { id } }) => assistant.next(id),
  "assistant.resultExcel": ({ params: { id } }) => assistant.resultExcel(id),
});
