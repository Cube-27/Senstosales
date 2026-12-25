import type { ReactNode } from "react";

import { cn } from "../../lib/cn.ts";

export interface SaveBarProps {
  /** What saving will do, in one line. */
  readonly summary: string;
  /** Something to notice that does not stop the save. */
  readonly note?: string | null;
  /** Why the last save did not happen; shown in place of the note. */
  readonly error: string | null;
  /** Cancel and the one main action. */
  readonly children: ReactNode;
}

/**
 * An entry page's foot, always in view: what will be saved, then the buttons. Two lines are
 * always kept for the message, and a longer one scrolls, so the buttons never move (C8).
 */
export function SaveBar({ summary, note = null, error, children }: SaveBarProps) {
  return (
    <div className="sticky bottom-0 z-10 -mx-6 -mb-6 flex items-center gap-3 border-t border-border bg-surface px-6 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate role-body-text">{summary}</p>
        <p
          role={error === null ? undefined : "alert"}
          className={cn("h-10 overflow-y-auto role-body-text-sm", error === null ? "text-warning" : "text-error")}
        >
          {error ?? note}
        </p>
      </div>
      {children}
    </div>
  );
}
