// The header's Ask button and the assistant's panel (A-30). The panel loads on the first open, keeping it out of the
// shell bundle (INV-104), and stays mounted while closed, so a question goes on being answered and nothing is lost.
import { useLocation } from "@tanstack/react-router";
import { lazy, Suspense, useRef, useState } from "react";

import { Assistant } from "../../lib/icons.ts";
import { LOGIN } from "../../lib/session.ts";
import { Button } from "../ui/button.tsx";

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
      <Button
        ref={button}
        type="button"
        size="sm"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setOpened(true);
        }}
      >
        <Assistant aria-hidden />
        Ask
      </Button>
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
