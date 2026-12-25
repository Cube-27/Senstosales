import { fmtInstantDateTime } from "@senstosales/schemas";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../../common/index.ts";
import { type AuditRow, changesOf, sentenceOf } from "./describe.ts";

export interface LogDetailDialogProps {
  /** The row shown; closed while null. */
  readonly entry: AuditRow | null;
  onClose(): void;
}

const CELL = "border border-border px-3 py-2 break-words";

function Changes({ entry }: { readonly entry: AuditRow }) {
  const changes = changesOf(entry);
  if (changes.length === 0) return <p className="role-helper-text">There is nothing more to show in simple words.</p>;
  return (
    <table className="w-full table-fixed border-collapse text-left">
      <thead className="bg-surface-sunken">
        <tr>
          {["What", "Before", "After"].map((heading) => (
            <th key={heading} scope="col" className={`${CELL} role-table-header`}>
              {heading}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {changes.map((change) => (
          <tr key={change.key}>
            <th scope="row" className={`${CELL} role-field-label`}>
              {change.label}
            </th>
            <td className={`${CELL} role-table-cell`}>{change.before}</td>
            <td className={`${CELL} role-table-cell`}>{change.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One History row: the sentence and its time, the values changed, and on demand the stored row as it is. */
export function LogDetailDialog({ entry, onClose }: Readonly<LogDetailDialogProps>) {
  return (
    <Dialog open={entry !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl gap-0 p-0 sm:max-w-2xl">
        {entry && (
          <>
            <DialogHeader className="border-b border-border py-4 pr-14 pl-6">
              <DialogTitle>{sentenceOf(entry)}</DialogTitle>
              <DialogDescription>{fmtInstantDateTime(entry.at)}</DialogDescription>
            </DialogHeader>
            {/* A fixed height, so opening the technical details does not move the dialog. */}
            <div className="flex h-96 flex-col gap-4 overflow-y-auto p-6">
              <Changes entry={entry} />
              <details>
                <summary className="role-field-label">Technical details</summary>
                <pre
                  data-testid="payload"
                  className="mt-2 overflow-x-auto rounded-md border border-border bg-surface-sunken p-3 role-metadata"
                >
                  {JSON.stringify(
                    {
                      action: entry.action,
                      actor: entry.actor,
                      entityType: entry.entityType,
                      entityId: entry.entityId,
                      before: entry.before,
                      after: entry.after,
                      jobId: entry.jobId,
                    },
                    null,
                    2,
                  )}
                </pre>
              </details>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
