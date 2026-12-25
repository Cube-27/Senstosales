// What the lists and the order and receipt pages share: the mismatch tag, a table's heading with its totals, and the
// delete at the foot of a document's page.
import type { Qty } from "@senstosales/domain";
import { fmtQty } from "@senstosales/schemas";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { api, useInvalidate } from "../../lib/api.ts";
import { Delete } from "../../lib/icons.ts";
import { Badge, Button, ConfirmDialog, useToast } from "../common/index.ts";

/** Says a row has open flags (§12.3). It keeps its place when there are none (C8, INV-60, INV-71). */
export function MismatchTag({ count, title }: { readonly count: number; readonly title?: string | undefined }) {
  const none = count === 0;
  return (
    <Badge
      color="warning"
      size="sm"
      className={none ? "invisible" : undefined}
      aria-hidden={none}
      title={title ?? `${count} to check`}
    >
      Mismatch
    </Badge>
  );
}

/** An items table's title with the document's totals beside it. */
export function ItemsHeading({
  title,
  totals,
}: {
  readonly title: string;
  readonly totals: readonly (readonly [label: string, qty: Qty])[];
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
      <h2 className="role-section-title">{title}</h2>
      {totals.map(([label, qty]) => (
        <span key={label} className="role-metadata">
          {label} <span className="role-field-value tabular-nums">{fmtQty(qty)}</span>
        </span>
      ))}
    </div>
  );
}

export interface DeleteDocumentProps {
  readonly kind: "order" | "store receipt";
  readonly id: string;
  readonly number: string;
  /** What goes with it, in the confirm dialog. */
  readonly warning: string;
  /** Why it cannot be deleted (INV-35), shown beside the disabled button. */
  readonly blocked?: string | null;
}

const DELETES = {
  order: { route: "po.delete", list: "/po", resources: ["po"] },
  "store receipt": { route: "srv.delete", list: "/srv", resources: ["srv", "po"] },
} as const;

/**
 * Deletes the document after a confirmation and goes back to its list. A refused delete keeps the dialog open with the
 * server's reason.
 */
export function DeleteDocument({ kind, id, number, warning, blocked = null }: Readonly<DeleteDocumentProps>) {
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { route, list, resources } = DELETES[kind];

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api.request(route, { params: { id } });
      toast("Deleted", `Deleted ${kind} ${number}.`, "success");
      // Leave first, so the deleted document's page is not refetched.
      await navigate({ to: list });
      void invalidate(...resources);
    } catch (e) {
      setError(e instanceof Error ? e.message : "It could not be deleted. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3 border-t border-border pt-4">
      <Button variant="outline" className="text-error" disabled={blocked !== null} onClick={() => setOpen(true)}>
        <Delete aria-hidden />
        Delete {kind}
      </Button>
      {blocked && <span className="role-helper-text">{blocked}</span>}
      <ConfirmDialog
        open={open}
        onClose={() => {
          setError(null);
          setOpen(false);
        }}
        onConfirm={() => void remove()}
        title={`Delete ${kind} ${number}?`}
        warningText={warning}
        message={
          error ? (
            <p role="alert" className="role-helper-text text-error">
              {error}
            </p>
          ) : undefined
        }
        confirmLabel="Delete"
        variant="danger"
        loading={busy}
      />
    </div>
  );
}
