import { useBlocker } from "@tanstack/react-router";

import { LOGIN } from "../../lib/session.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

export interface LeaveGuardProps {
  /** Whether leaving now would lose something, asked at that moment. */
  unsaved(): boolean;
  /** What is lost, in plain words. */
  readonly warningText: string;
}

/**
 * Asks before the page is left with unsaved work. A save that opens another page goes past it with `ignoreBlocker`.
 * An ended session is not held: nothing can be saved without logging in again.
 */
export function LeaveGuard({ unsaved, warningText }: Readonly<LeaveGuardProps>) {
  const blocker = useBlocker({
    shouldBlockFn: ({ next }) => next.pathname !== LOGIN && unsaved(),
    enableBeforeUnload: unsaved,
    withResolver: true,
  });
  return (
    <ConfirmDialog
      open={blocker.status === "blocked"}
      onClose={() => blocker.reset?.()}
      onConfirm={() => blocker.proceed?.()}
      title="Leave without saving?"
      warningText={warningText}
      confirmLabel="Leave without saving"
      cancelLabel="Stay here"
    />
  );
}
