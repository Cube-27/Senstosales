import { cn } from "../../../lib/cn.ts";
import { Button } from "../../common/index.ts";
import { type Chip, CHIPS } from "./chips.ts";

export interface SmartFilterChipsProps {
  isActive(chip: Chip): boolean;
  onToggle(chip: Chip): void;
  /** Show all: every filter off. */
  onClear(): void;
  /** Any filter is on; without one Show all is hidden in its slot (INV-71). */
  readonly canClear: boolean;
}

/** The tracker's quick filters: each a toggle, the chosen one filled; Show all clears every filter. */
export function SmartFilterChips({ isActive, onToggle, onClear, canClear }: Readonly<SmartFilterChipsProps>) {
  return (
    <div className="flex w-full min-w-0 items-center gap-2 border-b border-border px-4 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
        {CHIPS.map((chip) => {
          const on = isActive(chip);
          return (
            <Button
              key={chip.id}
              variant={on ? "default" : "outline"}
              size="sm"
              aria-pressed={on}
              onClick={() => onToggle(chip)}
            >
              {chip.label}
            </Button>
          );
        })}
      </div>
      <Button variant="ghost" size="sm" onClick={onClear} className={cn(!canClear && "invisible")}>
        Show all
      </Button>
    </div>
  );
}
