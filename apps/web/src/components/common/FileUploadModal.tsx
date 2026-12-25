import { fmtCount } from "@senstosales/schemas/formatters";
import { useSyncExternalStore } from "react";

import { Loading, X } from "../../lib/icons.ts";
import { cn } from "../../lib/cn.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog.tsx";
import { countOf, resultText } from "./results.ts";

/** One file's outcome, as the upload API reports it (accepted, skipped as older, failed with a reason). */
export interface UploadOutcome {
  readonly status: "accepted" | "skipped" | "failed";
  readonly reason: string | null;
}

type Phase = "uploading" | "cancelled" | "complete";
type Result = UploadOutcome & { readonly name: string };

interface UploadState {
  readonly phase: Phase;
  readonly results: readonly Result[];
}

/** One upload run: started by the handler that picked the files, shown by {@link FileUploadModal}. */
export interface UploadRun {
  readonly files: readonly File[];
  subscribe(listener: () => void): () => void;
  state(): UploadState;
  /** Stops after the file in flight. */
  cancel(): void;
}

export interface FileUploadModalProps {
  /** The run to show; null keeps the dialog closed. */
  readonly run: UploadRun | null;
  onClose(): void;
  readonly title?: string;
}

type Upload = (file: File) => Promise<UploadOutcome>;

async function uploadOne(onUpload: Upload, file: File): Promise<Result> {
  try {
    return { name: file.name, ...(await onUpload(file)) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "This file could not be added. Try again.";
    return { name: file.name, status: "failed", reason };
  }
}

/**
 * Uploads `files` one by one through `onUpload` (a throw counts as a failure with the error's message). Cancelling,
 * or closing the screen that shows the run, stops it after the file in flight.
 */
export function startUpload(files: readonly File[], onUpload: Upload): UploadRun {
  let state: UploadState = { phase: "uploading", results: [] };
  let cancelled = false;
  let shown = false;
  const listeners = new Set<() => void>();
  const update = (next: Partial<UploadState>): void => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };
  // A screen that showed the run and no longer does was closed; React re-subscribes within the same task (StrictMode),
  // so the check before each next file sees only a real close.
  const stopped = (): boolean => cancelled || (shown && listeners.size === 0);
  void (async () => {
    for (const file of files) {
      if (stopped()) break;
      const result = await uploadOne(onUpload, file);
      update({ results: [...state.results, result] });
    }
    update({ phase: cancelled ? "cancelled" : "complete" });
  })();
  return {
    files,
    subscribe(listener) {
      shown = true;
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    state: () => state,
    cancel() {
      cancelled = true;
    },
  };
}

/** What a closed dialog shows: nothing runs. One state object, so the store reads as unchanged. */
const IDLE_STATE: UploadState = { phase: "complete", results: [] };
const IDLE: UploadRun = { files: [], subscribe: () => () => {}, state: () => IDLE_STATE, cancel() {} };

/** Where the run stands, in words. */
function statusText({ phase, results }: UploadState): string {
  if (phase === "uploading") return "Adding files...";
  const count = { accepted: 0, skipped: 0, failed: 0 };
  for (const r of results) count[r.status] += 1;
  const result = resultText(`${countOf(count.accepted, "file")} added`, count);
  return phase === "cancelled" ? `Stopped. ${result}` : result;
}

/**
 * The upload dialog: shows a run's progress, then what came in and, per file not accepted, the reason in full
 * (SPEC-16). Stop ends it after the file in flight; the dialog closes only when no upload runs. The list's place is
 * kept from the start, so a reason moves nothing (C8).
 */
export function FileUploadModal({ run, onClose, title = "Add files" }: Readonly<FileUploadModalProps>) {
  const shown = run ?? IDLE;
  const state = useSyncExternalStore(shown.subscribe, shown.state);
  const { phase, results } = state;
  const { files } = shown;

  const uploading = phase === "uploading";
  const percent = files.length === 0 ? 0 : Math.round((results.length / files.length) * 100);
  const notAccepted = results.filter((r) => r.status !== "accepted");

  return (
    <Dialog open={run !== null} onOpenChange={(next) => !next && !uploading && onClose()}>
      <DialogContent className="sm:max-w-[var(--modal-width-xl)]" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{countOf(files.length, "file")} chosen</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <div className="flex justify-between gap-4 role-body-text">
            <p role="status" className="flex min-h-12 items-center gap-2">
              {uploading && <Loading className="size-4 shrink-0 animate-spin" aria-hidden />}
              {statusText(state)}
            </p>
            <span className="shrink-0 self-center tabular-nums">
              {`${fmtCount(results.length)} of ${fmtCount(files.length)}`}
            </span>
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken"
            role="progressbar"
            aria-label="Progress"
            aria-valuenow={percent}
          >
            <div
              className={cn("h-full rounded-full bg-primary", phase === "cancelled" && "bg-warning")}
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
        <div className="h-40 overflow-y-auto rounded-md border border-border p-3">
          {notAccepted.length > 0 ? (
            <ul className="space-y-2" aria-label="Not added">
              {notAccepted.map((r) => (
                <li key={r.name} className="role-body-text-sm">
                  <span className="block break-words">{r.name}</span>
                  <span className={cn("block", r.status === "failed" ? "text-error" : "text-warning")}>
                    {r.reason ?? (r.status === "skipped" ? "You already have a newer copy." : "Could not be read.")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="role-helper-text">Files that cannot be added are listed here, with the reason.</p>
          )}
        </div>
        <div className="flex justify-end">
          {uploading ? (
            <Button variant="outline" onClick={shown.cancel}>
              <X aria-hidden />
              Stop
            </Button>
          ) : (
            <Button onClick={onClose}>Done</Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
