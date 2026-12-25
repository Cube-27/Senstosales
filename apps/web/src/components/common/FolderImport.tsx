import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "../../lib/api.ts";
import { isActive, jobQuery } from "../../lib/jobs.ts";
import { FolderOpen, Loading } from "../../lib/icons.ts";
import { pickHtmlFolder, stageFolder } from "../../lib/upload.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog.tsx";
import { JobProgress } from "./JobProgress.tsx";
import { countOf } from "./results.ts";

export interface FolderImportProps {
  readonly open: boolean;
  onClose(): void;
  /** Called when the dialog closes after a job ran, so the screen behind can refresh. */
  onImported?(): void;
}

type Kind = "po" | "srv";

/** One folder's import: not started, its files uploading to staging, its job, or a message why it did not start. */
type Run =
  | { readonly step: "idle" }
  | { readonly step: "staging"; readonly count: number }
  | { readonly step: "job"; readonly jobId: string; readonly tooLarge: readonly string[] }
  | { readonly step: "error"; readonly message: string };

const IDLE: Run = { step: "idle" };
const LABEL: Record<Kind, { title: string; things: string }> = {
  po: { title: "1. Orders", things: "orders" },
  srv: { title: "2. Store receipts", things: "store receipts" },
};

/** Whether the folder's import is under way: staging, or its job not yet ended (read from the job's own query). */
function useRunning(run: Run): boolean {
  const job = useQuery({ ...jobQuery(run.step === "job" ? run.jobId : ""), enabled: run.step === "job" }).data?.job;
  return run.step === "staging" || (run.step === "job" && (job === undefined || isActive(job)));
}

/** Picks a folder, stages its HTML files and starts the folder-import job; never throws. */
async function startImport(kind: Kind, update: (run: Run) => void): Promise<void> {
  try {
    const files = await pickHtmlFolder();
    if (files === null) return;
    if (files.length === 0) {
      update({ step: "error", message: "This folder has no saved BHEL pages (.html files). Choose another folder." });
      return;
    }
    update({ step: "staging", count: files.length });
    const staged = await stageFolder(kind, files);
    if (staged.stagingId === null) {
      update({ step: "error", message: "No files were added: each is larger than 10 MB." });
      return;
    }
    const type = kind === "po" ? "po.import-folder" : "srv.import-folder";
    const job = await api.request("jobs.start", { body: { type, stagingId: staged.stagingId } });
    update({ step: "job", jobId: job.id, tooLarge: staged.tooLarge });
  } catch (error) {
    update({
      step: "error",
      message: error instanceof Error ? error.message : "The files could not be added. Try again.",
    });
  }
}

function FolderStep(
  props: Readonly<{
    readonly kind: Kind;
    readonly run: Run;
    readonly running: boolean;
    readonly disabled: boolean;
    onPick(): void;
  }>,
) {
  const { kind, run } = props;
  const { title, things } = LABEL[kind];
  return (
    <section
      aria-label={kind === "po" ? "Orders folder" : "Store receipts folder"}
      className="flex min-w-0 flex-col gap-3 rounded-md border border-border p-3"
    >
      <h3 className="role-section-title">{title}</h3>
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        disabled={props.disabled || props.running}
        onClick={props.onPick}
      >
        <FolderOpen aria-hidden />
        Choose {things} folder
      </Button>
      {/* Every step fills the same box, so moving between them moves nothing (C8). */}
      <div className="h-72">
        {run.step === "job" ? (
          <div className="flex h-full flex-col gap-1">
            <JobProgress key={run.jobId} jobId={run.jobId} />
            <p className="truncate role-helper-text text-warning" title={run.tooLarge.join(", ")}>
              {run.tooLarge.length > 0 && `Not added (larger than 10 MB): ${run.tooLarge.join(", ")}`}
            </p>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center gap-2 rounded-md bg-surface-sunken p-4 text-center">
            {run.step === "staging" && <Loading className="size-4 animate-spin" aria-hidden />}
            <p role={run.step === "error" ? "alert" : undefined} className="role-helper-text">
              {run.step === "staging" && `Reading ${countOf(run.count, "file")}...`}
              {run.step === "error" && <span className="text-error">{run.message}</span>}
              {run.step === "idle" && `Choose the folder where you saved the BHEL pages of ${things}.`}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Folder import (ARCHITECTURE §7.4, SPEC-16): pick a folder of PO pages, then one of SRV pages; each is staged and
 * imported by a background job whose progress and summary show in place. The dialog closes only when nothing runs.
 */
export function FolderImport({ open, onClose, onImported }: Readonly<FolderImportProps>) {
  const [runs, setRuns] = useState<Record<Kind, Run>>({ po: IDLE, srv: IDLE });
  const running: Record<Kind, boolean> = { po: useRunning(runs.po), srv: useRunning(runs.srv) };
  const busy = running.po || running.srv;
  const update = (kind: Kind) => (run: Run) => setRuns((all) => ({ ...all, [kind]: run }));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || busy) return;
        if (runs.po.step === "job" || runs.srv.step === "job") onImported?.();
        setRuns({ po: IDLE, srv: IDLE });
        onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Add files from folders</DialogTitle>
          <DialogDescription>
            Add the orders first, then the store receipts, so each receipt finds its order.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(["po", "srv"] as const).map((kind) => (
            <FolderStep
              key={kind}
              kind={kind}
              run={runs[kind]}
              // One job runs at a time (INV-98); POs go first so SRV lines find their POs (§7.4).
              running={running[kind]}
              disabled={running[kind === "po" ? "srv" : "po"]}
              onPick={() => void startImport(kind, update(kind))}
            />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
