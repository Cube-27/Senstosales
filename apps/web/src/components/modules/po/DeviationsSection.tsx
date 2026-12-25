import type { RouteOutput } from "@senstosales/schemas";
import { fmtInstantDate } from "@senstosales/schemas";
import { useState } from "react";

import { api, useInvalidate } from "../../../lib/api.ts";
import { Check, CheckCircle } from "../../../lib/icons.ts";
import { Button, useToast } from "../../common/index.ts";
import { mismatchName, mismatchText } from "../mismatch-text.ts";

type Flag = RouteOutput<"po.detail">["flags"][number];

export interface DeviationsSectionProps {
  readonly flags: readonly Flag[];
  /** Item number by PO item id, for flags on an item. */
  readonly itemNo: (id: string) => string | undefined;
}

/**
 * The order's open flags (spec §8, A-7), each marked as checked here (acknowledge, INV-59). Every flag shown on this
 * visit keeps its row: the refetched page no longer lists a checked flag, but it stays here until the page is opened
 * again, so checking one moves nothing (C8). Flags opened meanwhile are added at the end.
 */
export function DeviationsSection({ flags, itemNo }: DeviationsSectionProps) {
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState(flags);
  const added = flags.filter((f) => !shown.some((s) => s.id === f.id));
  if (added.length > 0) setShown([...shown, ...added]);
  if (shown.length === 0) return null;

  async function check(flag: Flag) {
    try {
      await api.request("flags.acknowledge", { params: { id: flag.id }, body: { note: null } });
      setChecked((done) => new Set(done).add(flag.id));
      await invalidate("flags", "po");
    } catch (error) {
      toast("Not saved", error instanceof Error ? error.message : "Try again.", "error");
    }
  }

  return (
    <section aria-label="Mismatches" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-4">
        <h2 className="role-section-title">Mismatches</h2>
        <p className="role-helper-text">Check each one, then press Mark as checked.</p>
      </div>
      <ul className="divide-y divide-border rounded-md border border-warning/40 bg-surface">
        {shown.map((flag) => {
          const item = flag.scopeType === "po_item" ? itemNo(flag.scopeId) : undefined;
          return (
            <li key={flag.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <p className="role-field-value">
                  {item && `Item ${item}: `}
                  {mismatchName(flag)}
                </p>
                <p className="role-helper-text">
                  {mismatchText(flag)} Found on {fmtInstantDate(flag.openedAt)}.
                </p>
              </div>
              <div className="flex h-9 w-44 shrink-0 items-center justify-end">
                {checked.has(flag.id) ? (
                  <span className="inline-flex items-center gap-1 role-helper-text text-success">
                    <CheckCircle className="size-4" aria-hidden />
                    Checked
                  </span>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => void check(flag)}>
                    <Check aria-hidden />
                    Mark as checked
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
