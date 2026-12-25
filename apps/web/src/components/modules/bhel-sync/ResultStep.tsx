// Step 4 of getting pages from BHEL (SPEC-19 §2): the job's progress, then its result with a link to what came in. The
// buttons' row is there from the start, so the end of the job moves nothing (C8).
import { Link } from "@tanstack/react-router";

import { useMarkStale } from "../../../lib/api.ts";
import { cn } from "../../../lib/cn.ts";
import { Button, JobProgress } from "../../common/index.ts";
import type { Kind } from "./scrape.ts";

const LIST = {
  PO: { to: "/po", label: "See orders" },
  SRV: { to: "/srv", label: "See store receipts" },
} as const;

export interface ResultStepProps {
  readonly kind: Kind;
  readonly jobId: string;
  readonly running: boolean;
  /** Starts over at the login. */
  onAgain(): void;
}

export function ResultStep({ kind, jobId, running, onAgain }: Readonly<ResultStepProps>) {
  const markStale = useMarkStale();
  const { to, label } = LIST[kind];
  return (
    <div className="flex max-w-xl flex-col gap-3">
      <JobProgress key={jobId} jobId={jobId} />
      <div className={cn("flex items-center gap-2", running && "invisible")}>
        <Button asChild>
          <Link to={to} onClick={() => markStale("po", "srv")}>
            {label}
          </Link>
        </Button>
        <Button variant="outline" onClick={onAgain}>
          Get more from BHEL
        </Button>
      </div>
      <p className="min-h-5 role-helper-text">
        {running ? "Stay on this page to see the result." : "BHEL has logged you out. To get more, log in again."}
      </p>
    </div>
  );
}
