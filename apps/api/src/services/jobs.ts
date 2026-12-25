// Start, list, read and cancel background jobs (SPEC-08 §2, INV-98). The Jobs adapter runs them.
import type { Db } from "@senstosales/db";
import { WriteBatch } from "@senstosales/db";

import { ConflictError, NotFoundError } from "../errors.ts";
import { newId } from "../ids.ts";
import type { Clock } from "../ports/clock.ts";
import type { Jobs, JobStart } from "../ports/jobs.ts";
import type { JobEventRow, JobRow } from "../repositories/jobs.ts";
import {
  activeJobs,
  cancelOrphan,
  findJob,
  isActive,
  jobEvents,
  listJobs,
  queueIfIdle,
  requestCancel,
} from "../repositories/jobs.ts";

export function jobsService({ db, clock, jobs }: { db: Db; clock: Clock; jobs: Jobs }) {
  async function load(id: string): Promise<JobRow> {
    const row = await findJob(db, id);
    if (row === null) throw new NotFoundError("job-not-found", "This job was not found.");
    return row;
  }

  /** Jobs being queued here, which no worker holds yet. */
  const starting = new Set<string>();

  /**
   * Ends every queued or running job that nothing runs: the app was closed, or the power went, while it ran (EC-28).
   * Left alone, its row would refuse each later sync, import, backup and restore.
   */
  async function endOrphans(): Promise<void> {
    const orphans = (await activeJobs(db)).filter(({ id }) => !jobs.holds(id) && !starting.has(id));
    if (orphans.length === 0) return;
    const finishedAt = clock.now();
    await orphans.reduce((batch, row) => batch.add(cancelOrphan(db, row, finishedAt)), new WriteBatch(db)).commit();
  }

  async function queue(id: string, start: JobStart): Promise<JobRow> {
    await new WriteBatch(db).add(queueIfIdle(db, { id, type: start.type, createdAt: clock.now() })).commit();
    const row = await findJob(db, id);
    if (row === null) {
      throw new ConflictError("job-running", "Another job is running. Wait for it to finish, or cancel it.");
    }
    jobs.enqueue(id, start);
    return row;
  }

  return {
    endOrphans,

    async start(start: JobStart): Promise<JobRow> {
      const id = newId();
      starting.add(id);
      try {
        await endOrphans();
        return await queue(id, start);
      } finally {
        starting.delete(id);
      }
    },

    list: (query: Parameters<typeof listJobs>[1]) => listJobs(db, query),

    async detail(id: string): Promise<{ job: JobRow; events: JobEventRow[] }> {
      return { job: await load(id), events: await jobEvents(db, id) };
    },

    /**
     * The worker stops after the document in progress. A queued or running job that no worker holds, left by an
     * earlier run of the app (EC-28), ends at once, so a new job can start. A finished job is returned as it is.
     */
    async cancel(id: string): Promise<JobRow> {
      const row = await load(id);
      const batch = new WriteBatch(db).add(requestCancel(db, id));
      if (isActive(row) && !jobs.holds(id)) batch.add(cancelOrphan(db, row, clock.now()));
      await batch.commit();
      return load(id);
    },
  };
}

export type JobsService = ReturnType<typeof jobsService>;
