import { fmtCount, fmtFlagType } from "@senstosales/schemas/formatters";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { Loading, X } from "../../lib/icons.ts";
import { isActive, type Job, jobQuery, jobSummary, type JobSummary } from "../../lib/jobs.ts";
import { Button } from "../ui/button.tsx";
import { countOf, resultText } from "./results.ts";
import { useToast } from "./Toast.tsx";

export interface JobProgressProps {
  readonly jobId: string;
}

const STATUS_TEXT: Record<Job["status"], { text: string; className: string }> = {
  queued: { text: "Waiting to start", className: "text-muted" },
  running: { text: "Working", className: "text-muted" },
  done: { text: "Finished", className: "text-success" },
  failed: { text: "Could not finish", className: "text-error" },
  cancelled: { text: "Stopped", className: "text-warning" },
};

/** What the job brought in, by its type: a BHEL receipts page covers one order. */
function addedText({ type, progress: { done } }: Job): string {
  if (type === "po.scrape") return `${countOf(done, "order")} saved`;
  if (type === "srv.scrape") return `Receipts for ${countOf(done, "order")} saved`;
  return `${countOf(done, "file")} added`;
}

/** The line under the bar: the document in progress while the job runs, then what came of it. */
function messageOf(job: Job): string {
  if (isActive(job)) return job.progress.current ? `Now: ${job.progress.current}` : "";
  const result = resultText(addedText(job), job.progress);
  return job.error === null ? result : `${job.error} ${result}.`;
}

/** The mismatches the job found, by type. */
function mismatchText(flags: JobSummary["flags"]): string {
  const found = Object.entries(flags).filter(([, count]) => count > 0);
  if (found.length === 0) return "No mismatches found";
  const list = found.map(([type, count]) => `${fmtFlagType(type).toLowerCase()} ${fmtCount(count)}`);
  return `Mismatches to check: ${list.join(", ")}`;
}

/** An ended job's mismatches, then each skipped or failed file with its reason in full. */
function Details({ job }: { readonly job: Job }) {
  const summary = jobSummary(job);
  if (isActive(job) || summary === null) return null;
  const issues = [
    ...summary.skippedDocuments.map((d) => ({ ...d, failed: false })),
    ...summary.failedDocuments.map((d) => ({ ...d, failed: true })),
  ];
  return (
    <div className="flex flex-col gap-1 p-2">
      <p className="role-body-text-sm">{mismatchText(summary.flags)}</p>
      <ul aria-label="Not added" className="space-y-1">
        {issues.map((issue) => (
          <li key={`${issue.failed}-${issue.document}`} className="role-body-text-sm">
            <span className="block break-words">{issue.document}</span>
            <span className={cn("block", issue.failed ? "text-error" : "text-warning")}>{issue.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const NOT_STARTED: Job["progress"] = { total: 0, done: 0, skipped: 0, failed: 0, current: null };

/** The status, how many are through, the bar and one line of words; before the first poll, a waiting job. */
function ProgressBar({ job, active }: { readonly job: Job | undefined; readonly active: boolean }) {
  const progress = job?.progress ?? NOT_STARTED;
  const processed = progress.done + progress.skipped + progress.failed;
  const percent = progress.total === 0 ? 0 : Math.floor((processed * 100) / progress.total);
  const status = STATUS_TEXT[job?.status ?? "queued"];
  return (
    <div className="space-y-2">
      <div className="flex justify-between role-body-text-sm">
        <span className={cn("flex items-center gap-2", status.className)}>
          {active && <Loading className="size-3 animate-spin" aria-hidden />}
          {job?.cancelRequested && active ? "Stopping..." : status.text}
        </span>
        <span className="tabular-nums">{`${fmtCount(processed)} of ${fmtCount(progress.total)}`}</span>
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken"
        role="progressbar"
        aria-label="Progress"
        aria-valuenow={percent}
      >
        <div
          className={cn("h-full rounded-full bg-primary", job?.status === "cancelled" && "bg-warning")}
          style={{ width: `${percent}%` }}
        />
      </div>
      {/* Two lines are always kept for it, so the end of the job moves nothing (C8). */}
      <p role={active ? undefined : "status"} className="h-11 overflow-y-auto role-body-text-sm">
        {job && messageOf(job)}
      </p>
    </div>
  );
}

/**
 * A background job's progress (ARCHITECTURE §7.3, §7.4), polled every 2 s while it runs: how many are through and the
 * current document, with Stop; once it ends, what came in, the skipped and failed files with reasons, and the
 * mismatches by type. The panel keeps one footprint throughout, so polling moves nothing (C8). Shared with SPEC-19.
 */
export function JobProgress({ jobId }: JobProgressProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const query = useQuery(jobQuery(jobId));
  const job = query.data?.job;
  const [cancelling, setCancelling] = useState(false);

  async function cancel() {
    setCancelling(true);
    try {
      const updated = await api.request("jobs.cancel", { params: { id: jobId } });
      queryClient.setQueryData(jobQuery(jobId).queryKey, (old) => old && { ...old, job: updated });
    } catch (error) {
      toast("Could not stop", error instanceof Error ? error.message : "Try again.", "error");
    } finally {
      setCancelling(false);
    }
  }

  const active = job === undefined || isActive(job);
  return (
    <div className="flex flex-col gap-3" aria-busy={active}>
      <ProgressBar job={job} active={active} />
      <div className="h-24 overflow-y-auto rounded-md border border-border">{job && <Details job={job} />}</div>
      <Button
        variant="outline"
        size="sm"
        className={cn("self-start", !active && "invisible")}
        disabled={cancelling || job?.cancelRequested === true}
        onClick={() => void cancel()}
      >
        <X aria-hidden />
        Stop
      </Button>
    </div>
  );
}
