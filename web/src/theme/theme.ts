// Light, dark, or whatever the device uses. Kept on this device only.

export type Theme = "light" | "dark" | "system";

export const THEME_KEY = "spark.theme";

/**
 * Run in the document's head, before anything is painted, so a chosen theme
 * never flashes the other one first.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export function readTheme(): Theme {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    // Reading `localStorage` itself throws where the browser blocks it.
    return "system";
  }
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  try {
    if (theme === "system") window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Blocked storage: the choice lasts until the page is reloaded.
  }
}
