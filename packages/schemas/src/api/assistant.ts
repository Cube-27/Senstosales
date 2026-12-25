// The assistant (A-30): its two keys, a recording turned into text, and a conversation that advances one step per call.
// Figures reach the screen ready formatted from the app's own data, never as the model typed them (INV-122).
import { z } from "zod";

import { zCount, zId, zIsoDate } from "../primitives.ts";

/** Which keys are saved; a key itself never leaves the API (INV-81). */
export const zAssistantStatus = z.object({ claudeKeySaved: z.boolean(), groqKeySaved: z.boolean() });

/** Copying from a document can bring in curly quotes or invisible characters, which a request cannot even carry. */
const zKey = z
  .string()
  .trim()
  .regex(/^[!-~]+$/, "This key was not copied correctly. Copy it again from the website.");

/** A key left out keeps the saved one. */
export const zAssistantKeysBody = z.object({ claudeKey: zKey.optional(), groqKey: zKey.optional() });

/** One recording, as the browser records it. */
export const zHearBody = z.object({ audio: z.base64().min(1), type: z.string().regex(/^audio\/[\w.+-]+(;.*)?$/) });
export const zHeard = z.object({ text: z.string() });

export const zAskBody = z.object({
  /** The conversation to go on with, or `null` to start one. */
  conversationId: zId.nullable(),
  text: z.string().trim().min(1).max(4000),
});

/** A record in the app that a row or an answer opens. */
export const zRecordRef = z.object({ kind: z.enum(["order", "receipt", "challan", "invoice"]), id: zId });

const zTableBlock = z.object({
  kind: z.literal("table"),
  /** The result the table shows, for its Excel download. */
  resultId: zId,
  title: z.string(),
  columns: z.array(z.object({ label: z.string(), numeric: z.boolean() })),
  /** The first rows; `total` counts them all. */
  rows: z.array(z.object({ cells: z.array(z.string()), opens: zRecordRef.nullable() })),
  total: zCount,
});

const zBarsBlock = z.object({
  kind: z.literal("bars"),
  resultId: zId,
  title: z.string(),
  /** `percent` is the bar's length against the longest one. */
  bars: z.array(z.object({ label: z.string(), value: z.string(), percent: z.int().min(0).max(100) })),
  total: zCount,
});

/** A file the answer offers; the web client downloads it through the file's own route. */
export const zOfferedFile = z.discriminatedUnion("file", [
  z.object({ file: z.literal("result"), id: zId, label: z.string() }),
  z.object({ file: z.enum(["challan", "certificate", "invoice"]), id: zId, label: z.string() }),
  z.object({
    file: z.enum([
      "order_register",
      "challan_register",
      "invoice_register",
      "pending_report",
      "reconciliation_report",
      "dispatch_report",
      "delivery_report",
    ]),
    from: zIsoDate.optional(),
    to: zIsoDate.optional(),
    label: z.string(),
  }),
]);

/** The app's screens the assistant can open. */
export const zScreen = z.enum([
  "home",
  "orders",
  "receipts",
  "challans",
  "invoices",
  "reports",
  "deliveries",
  "mismatches",
  "history",
  "new_challan",
  "new_invoice",
  "bhel_sync",
  "settings",
]);

export const zAnswer = z.object({
  text: z.string(),
  blocks: z.array(z.discriminatedUnion("kind", [zTableBlock, zBarsBlock])),
  files: z.array(zOfferedFile),
  /** A screen or record to open now. */
  open: z.union([zRecordRef, z.object({ screen: zScreen })]).nullable(),
});

/**
 * Where a question stands after one step: `working` says what is being looked up (`next` goes on), `done` has the
 * answer, and `failed` says in plain words why it stopped (`next` tries that step again).
 */
export const zTurn = z.object({
  conversationId: zId,
  state: z.enum(["working", "done", "failed"]),
  note: z.string(),
  answer: zAnswer.nullable(),
});
