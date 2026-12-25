import type { ReactNode } from "react";

import { FileDown, Loading } from "../../lib/icons.ts";
import { ExcelButton } from "./ExcelButton.tsx";

export interface DownloadButtonProps {
  /** An export is running: a spinner in the icon's place, so the button keeps its size (C8). */
  readonly busy: boolean;
  onClick(): void;
  /** The page's main button: filled. */
  readonly main?: boolean;
  readonly className?: string;
  /** What is downloaded, in words ("Challan Excel"). */
  readonly children: ReactNode;
}

/** The button that saves a page's Excel or CSV file. */
export function DownloadButton({
  busy,
  onClick,
  main = false,
  className = "",
  children,
}: Readonly<DownloadButtonProps>) {
  return (
    <ExcelButton
      variant={main ? "default" : "outline"}
      onClick={onClick}
      disabled={busy}
      aria-busy={busy}
      className={className}
    >
      {busy ? <Loading className="animate-spin" aria-hidden /> : <FileDown aria-hidden />}
      {children}
    </ExcelButton>
  );
}
