// The four steps of getting pages from BHEL, always all in view: which are done, which one is now, and what comes next.
// Every row keeps its size, so moving to the next step moves nothing (C8).
import { cn } from "../../../lib/cn.ts";
import { Check } from "../../../lib/icons.ts";

export const STEPS = [
  { id: "login", title: "Log in to BHEL", note: "Your BHEL username and password" },
  { id: "codes", title: "Type the codes", note: "One from a picture, one from your email" },
  { id: "choose", title: "Choose what to get", note: "Orders or store receipts" },
  { id: "result", title: "See the result", note: "What came in, and what did not" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];

export function StepList({ current }: { readonly current: StepId }) {
  const now = STEPS.findIndex((step) => step.id === current);
  return (
    <ol aria-label="Steps" className="flex flex-col gap-1">
      {STEPS.map((step, i) => (
        <li
          key={step.id}
          aria-current={i === now ? "step" : undefined}
          className={cn("flex h-16 items-center gap-3 rounded-md px-3", i === now && "bg-primary/10")}
        >
          <span
            className={cn(
              "flex size-7 shrink-0 items-center justify-center rounded-full border",
              i === now && "border-primary bg-primary text-primary-contrast",
              i < now && "border-success text-success",
              i > now && "border-border text-muted",
            )}
          >
            {i < now ? <Check className="size-4" aria-label="Done" /> : i + 1}
          </span>
          <span className="min-w-0">
            <span className="block role-body-text">{step.title}</span>
            <span className="block role-helper-text">{step.note}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
