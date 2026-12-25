import { useState } from "react";

import { cn } from "../../lib/cn.ts";
import { Moon } from "../../lib/icons.ts";
import { applyTheme, storedTheme } from "../../lib/theme.ts";

/** The header's dark mode switch, filled while dark mode is on. Its word stays the same, so it keeps its size (C8). */
export function ThemeToggle() {
  const [theme, setTheme] = useState(storedTheme);
  const isDark = theme === "dark";
  const toggle = (): void => {
    const next = isDark ? "light" : "dark";
    applyTheme(next);
    setTheme(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={isDark}
      className={cn(
        "flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-sm px-3 role-body-text-sm transition-colors hover:bg-surface-sunken",
        isDark && "bg-primary/10 text-accent",
      )}
    >
      <Moon className="size-4" aria-hidden />
      Dark mode
    </button>
  );
}
