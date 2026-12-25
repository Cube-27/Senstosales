// Step 3 of getting pages from BHEL (SPEC-19 §2): orders or store receipts, and how many or which ones. The message
// line and the help lines are always there, so typing moves nothing (C8).
import { fmtCount } from "@senstosales/schemas/formatters";

import { Button, ButtonGroup, FormField, Input, Textarea } from "../../common/index.ts";
import { filterIds, type Kind, MAX_BATCH, type PipelineConfig } from "./scrape.ts";

const KINDS = [
  { id: "PO", label: "Orders" },
  { id: "SRV", label: "Store receipts (SRV)" },
] as const satisfies ReadonlyArray<{ id: Kind; label: string }>;

const WORDS: Record<Kind, { howMany: string; button: string; note: string }> = {
  PO: {
    howMany: "How many orders",
    button: "Get orders",
    note: "Get the orders first, then the store receipts.",
  },
  SRV: {
    howMany: "Receipts for how many orders",
    button: "Get store receipts",
    note: "Get the orders first, so each receipt finds its order.",
  },
};

export interface ChooseStepProps {
  readonly kind: Kind;
  readonly config: PipelineConfig;
  /** What to correct before it can start, or null. */
  readonly configError: string | null;
  /** Why the last try did not start, or null. */
  readonly startError: string | null;
  readonly starting: boolean;
  onKind(kind: Kind): void;
  onChange(config: PipelineConfig): void;
  onStart(): void;
  onLogout(): void;
}

export function ChooseStep({ kind, config, ...props }: Readonly<ChooseStepProps>) {
  const words = WORDS[kind];
  const typed = filterIds(config.poNumbers).length;
  return (
    <div className="flex max-w-xl flex-col gap-3">
      <div>
        <ButtonGroup label="What to get" options={KINDS} value={kind} onChange={props.onKind} />
        <p className="mt-1.5 role-helper-text">{words.note}</p>
      </div>
      <FormField
        label={words.howMany}
        help={
          typed === 0
            ? `Counted from the top of BHEL's list, 1 to ${fmtCount(MAX_BATCH)}.`
            : "Not used: you typed order numbers."
        }
      >
        <Input
          type="number"
          min={1}
          max={MAX_BATCH}
          value={config.limit}
          disabled={typed > 0}
          onChange={(e) => props.onChange({ ...config, limit: e.target.value })}
          className="w-32 text-right"
        />
      </FormField>
      <FormField
        label="Or only these order numbers"
        help={typed === 0 ? "Put a comma or a space between numbers." : `Order numbers typed: ${fmtCount(typed)}`}
      >
        <Textarea
          rows={3}
          value={config.poNumbers}
          onChange={(e) => props.onChange({ ...config, poNumbers: e.target.value })}
          placeholder="4500001, 4500002"
          className="resize-none"
        />
      </FormField>
      <p role="alert" className="min-h-5 role-body-text-sm text-error">
        {props.configError ?? props.startError}
      </p>
      <div className="flex items-center gap-2">
        <Button onClick={props.onStart} disabled={props.configError !== null} loading={props.starting}>
          {words.button}
        </Button>
        <Button variant="ghost" onClick={props.onLogout} disabled={props.starting}>
          Log out of BHEL
        </Button>
      </div>
    </div>
  );
}
