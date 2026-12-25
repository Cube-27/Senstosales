// Backups in Settings (SPEC-21 §2, ARCHITECTURE §13.3): Back up now starts the `backup` job and follows it like any job
// (§7.3); Bring back replaces the data with a listed backup after a plain confirmation, then reloads the app. The outcome
// of either shows in one reserved line, and the list is a fixed-height table, so nothing around the panel moves (C8).
import type { RouteOutput } from "@senstosales/schemas";
import { keepPreviousData, queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { useClientPage } from "../../../hooks/useClientPage.ts";
import { api } from "../../../lib/api.ts";
import { cn } from "../../../lib/cn.ts";
import { isActive, type Job, jobQuery } from "../../../lib/jobs.ts";
import { reloadApp } from "../../../lib/reload.ts";
import { Button, type Column, ConfirmDialog, DataTable } from "../../common/index.ts";
import { madeOn } from "./backup-names.ts";

type Backup = RouteOutput<"backups.list">[number];

/** The list as of the last finished backup: the key changes when one finishes, so the new copy is read then. */
const backupsQuery = (after: string | null) =>
  queryOptions({
    queryKey: ["backups.list", {}, after] as const,
    queryFn: () => api.request("backups.list"),
    placeholderData: keepPreviousData,
  });

const KIND_LABEL: Record<Backup["kind"], string> = {
  daily: "Made by the app each day",
  manual: "Made by you",
  "pre-upgrade": "Before an app update",
  safety: "Before bringing back a backup",
};

const COLUMNS: Column<Backup>[] = [
  { key: "made", header: "Made on", width: "24%", render: (b) => madeOn(b.name), title: (b) => madeOn(b.name) },
  { key: "kind", header: "Why", width: "26%", render: (b) => KIND_LABEL[b.kind], title: (b) => KIND_LABEL[b.kind] },
  { key: "name", header: "File", width: "33%" },
];

type Outcome = { readonly text: string; readonly failed: boolean } | null;

/** The status line: a failed action's reason, else the backup's state (running or about to, saved, or why it did
 * not finish), else nothing before any action. */
function panelOutcome(error: Error | null, idle: boolean, job: Job | undefined): Outcome {
  if (error !== null) return { text: error.message, failed: true };
  if (idle) return null;
  if (job === undefined || isActive(job)) return { text: "Making a backup...", failed: false };
  if (job.status === "done") return { text: "Backup saved.", failed: false };
  return { text: job.error ?? "The backup did not finish. Try again.", failed: true };
}

/** Backup now: starts the `backup` job for a manual copy, which never replaces the daily one, and follows it through
 * the shared job query. */
function useBackupNow() {
  const start = useMutation({
    mutationFn: () => api.request("jobs.start", { body: { type: "backup", manual: true } }),
  });
  const jobId = start.data?.id;
  const detail = useQuery({ ...jobQuery(jobId ?? ""), enabled: jobId !== undefined });
  const job = detail.data?.job;
  const finished = job !== undefined && !isActive(job);
  return {
    start,
    job,
    /** Why the job could not be followed; the backup may still finish, and the list shows it on the next visit. */
    followError: detail.error,
    /** The finished job's id, once there is one. */
    finishedId: finished ? job.id : null,
    running: start.isPending || (jobId !== undefined && !finished && detail.error === null),
  };
}

function tableState(query: { readonly isError: boolean; readonly data: unknown }): "error" | "ready" | "loading" {
  if (query.isError) return "error";
  return query.data === undefined ? "loading" : "ready";
}

export function BackupPanel() {
  const [chosen, setChosen] = useState<string | null>(null);
  const { start, job, followError, finishedId, running: backingUp } = useBackupNow();
  const restore = useMutation({
    mutationFn: (name: string) => api.request("backups.restore", { body: { name } }),
    onSuccess: reloadApp,
    onError: () => setChosen(null),
  });
  const backups = useQuery(backupsQuery(finishedId));
  const paged = useClientPage(backups.data ?? []);

  // The latest action's outcome: starting either one resets the other.
  const outcome = panelOutcome(restore.error ?? start.error ?? followError, start.isIdle, job);

  const columns: Column<Backup>[] = [
    ...COLUMNS,
    {
      key: "restore",
      header: "",
      width: "17%",
      align: "right",
      render: (b) => (
        <Button variant="outline" size="sm" disabled={backingUp} onClick={() => setChosen(b.name)}>
          Bring back
        </Button>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-3 flex min-h-11 items-center gap-4">
        <Button
          loading={backingUp}
          disabled={restore.isPending}
          onClick={() => {
            restore.reset();
            start.mutate();
          }}
        >
          Back up now
        </Button>
        <output className={cn("min-w-0 flex-1 role-body-text-sm", outcome?.failed && "text-error")}>
          {outcome?.text ?? ""}
        </output>
      </div>
      <DataTable
        {...paged}
        columns={columns}
        rows={backups.data && paged.rows}
        state={tableState(backups)}
        error="The list of backups could not be opened."
        emptyText="No backups yet. Press Back up now to make one."
      />
      <ConfirmDialog
        open={chosen !== null}
        onClose={() => setChosen(null)}
        onConfirm={() => {
          start.reset();
          if (chosen !== null) restore.mutate(chosen);
        }}
        loading={restore.isPending}
        title="Bring back this backup?"
        warningText={`Everything goes back to how it was in ${chosen ?? ""}. What you typed after that is taken out. A copy of what you have now is saved first.`}
        confirmLabel="Bring back"
        variant="danger"
      />
    </div>
  );
}
