import type { ReactNode } from "react";

import { AlertTriangle } from "../../lib/icons.ts";
import { cn } from "../../lib/cn.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog.tsx";

export interface ConfirmDialogProps {
  readonly open: boolean;
  onClose(): void;
  onConfirm(): void;
  readonly title: string;
  readonly subtitle?: string;
  readonly warningText?: string;
  readonly message?: ReactNode;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly variant?: "danger" | "warning" | "info";
  /** While the action runs: both buttons disabled, the dialog cannot be closed, the confirm button reads "Wait...". */
  readonly loading?: boolean;
}

const TONE = {
  danger: { icon: "text-error", button: "destructive" },
  warning: { icon: "text-warning", button: "default" },
  info: { icon: "text-accent", button: "default" },
} as const;

/** Asks before something is deleted or cannot be undone: the question, what will happen, Cancel and the action. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  subtitle,
  warningText,
  message,
  confirmLabel = "Yes, go on",
  cancelLabel = "Cancel",
  variant = "warning",
  loading = false,
}: Readonly<ConfirmDialogProps>) {
  const tone = TONE[variant];
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !loading && onClose()}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="items-start">
            <AlertTriangle className={cn("mt-0.5 size-5 shrink-0", tone.icon)} aria-hidden />
            {title}
          </DialogTitle>
          <DialogDescription className={subtitle ? undefined : "sr-only"}>{subtitle ?? title}</DialogDescription>
        </DialogHeader>
        {warningText && <p className="role-body-text break-words">{warningText}</p>}
        {message && <div>{message}</div>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone.button} onClick={onConfirm} loading={loading}>
            {loading ? "Wait..." : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
