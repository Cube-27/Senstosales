import { useState } from "react";

import { Moon, Sun } from "../../lib/icons.ts";
import { applyTheme, storedTheme } from "../../lib/theme.ts";
import { Button } from "../ui/button.tsx";

/** The header's dark mode switch: only an icon, of what it turns on, with the words in its tooltip (owner, 2026-12-25). */
export function ThemeToggle() {
  const [theme, setTheme] = useState(storedTheme);
  const isDark = theme === "dark";
  const toggle = (): void => {
    const next = isDark ? "light" : "dark";
    applyTheme(next);
    setTheme(next);
  };

  const Icon = isDark ? Sun : Moon;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Dark mode"
      title={isDark ? "Light mode" : "Dark mode"}
      onClick={toggle}
      aria-pressed={isDark}
    >
      <Icon aria-hidden />
    </Button>
  );
}
