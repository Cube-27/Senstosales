// Light or dark (legacy: light by default, the choice remembered under `theme`). The `.dark` class on <html> switches
// the `globals.css` tokens.
export type Theme = "light" | "dark";

const KEY = "theme";

export function storedTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light"; // storage blocked: the default
  }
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
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // storage blocked: the theme holds until the page reloads
  }
}
