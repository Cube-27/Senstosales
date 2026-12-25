import { useId, useState } from "react";

import { Delete } from "../../lib/icons.ts";
import { Button, ConfirmDialog, useToast } from "../common/index.ts";

interface DeleteDocumentProps {
  /** The document in words: `challan 17`. */
  readonly name: string;
  /** Why it cannot be deleted, shown beside the button; `null` when it can be (INV-35). */
  readonly blocked: string | null;
  /** Deletes it and leaves the page. */
  remove(): Promise<void>;
}

/** A document page's Delete: asked about first, since it cannot be undone. */
export function DeleteDocument({ name, blocked, remove }: Readonly<DeleteDocumentProps>) {
  const reasonId = useId();
  const { toast } = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    try {
      await remove();
      toast("Deleted", `Deleted ${name}`, "success");
    } catch (error) {
      toast("Not deleted", error instanceof Error ? error.message : "Try again.", "error");
      setAsking(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {blocked !== null && (
        <span id={reasonId} className="role-helper-text">
          {blocked}
        </span>
      )}
      <Button
        variant="outline"
        size="sm"
        className="text-error"
        disabled={blocked !== null}
        aria-describedby={blocked === null ? undefined : reasonId}
        onClick={() => setAsking(true)}
      >
        <Delete aria-hidden />
        Delete
      </Button>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={() => void confirm()}
        title={`Delete ${name}?`}
        warningText="You cannot undo this."
        confirmLabel="Delete"
        variant="danger"
        loading={busy}
      />
    </>
  );
}
