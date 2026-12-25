// The header's Ask button and the assistant's panel (A-30). The panel loads on the first open, keeping it out of the
// shell bundle (INV-104), and stays mounted while closed, so a question goes on being answered and nothing is lost.
import { useLocation } from "@tanstack/react-router";
import { lazy, Suspense, useRef, useState } from "react";

import { cn } from "../../lib/cn.ts";
import { Assistant } from "../../lib/icons.ts";
import { LOGIN } from "../../lib/session.ts";

const AssistantPanel = lazy(() =>
  import("../modules/assistant/AssistantPanel.tsx").then((m) => ({ default: m.AssistantPanel })),
);

export function AssistantButton() {
  // Logging out ends the conversation: the next person starts with an empty one.
  const loggedOut = useLocation({ select: ({ pathname }) => pathname === LOGIN });
  return loggedOut ? null : <OpenAndPanel />;
}

function OpenAndPanel() {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setOpened(true);
        }}
        className={cn(
          "flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-sm bg-primary px-3 text-primary-contrast role-body-text-sm transition-colors hover:bg-primary-hover",
          open && "bg-primary-active",
        )}
      >
        <Assistant className="size-4" aria-hidden />
        Ask
      </button>
      {opened && (
        <Suspense fallback={null}>
          <AssistantPanel
            open={open}
            onClose={() => {
              setOpen(false);
              button.current?.focus();
            }}
          />
        </Suspense>
      )}
    </>
  );
}
