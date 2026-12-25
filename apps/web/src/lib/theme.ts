// Light or dark (legacy: light by default, the choice remembered under `theme`). The `.dark` class on <html> switches
// the `globals.css` tokens.
import { keep, kept } from "./kept.ts";

export type Theme = "light" | "dark";

const KEY = "theme";

export function storedTheme(): Theme {
  return kept(KEY) === "dark" ? "dark" : "light";
}

/**
 * Ends the hover fades that a theme change sets off: they would show the old colours on lines and fills after the page has
 * changed. Ending a parent's fade can start one in what inherits from it, hence more than one pass.
 */
function endFades(): void {
  for (let pass = 0; pass < 5; pass++) {
    const fades = document.getAnimations?.().filter((animation) => animation instanceof CSSTransition) ?? [];
    if (fades.length === 0) return;
    for (const fade of fades) fade.finish();
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
  endFades();
  keep(KEY, theme);
}
