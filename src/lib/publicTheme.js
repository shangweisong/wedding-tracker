import { sanitizeThemeTokens, isCompleteThemeTokens, themeTokenStyle } from "./themeTokens.js";

const PRESETS = new Set(["garden", "chinese", "minimal"]);

// One answer to "which look does this wedding use?" for every guest page.
// `style` carries the couple's own palette (#60). A palette with a missing
// colour, or an unknown theme, falls back to minimal rather than half-applying.
export function resolvePublicTheme(wedding) {
  if (wedding?.theme === "custom") {
    const tokens = sanitizeThemeTokens(wedding.theme_tokens);
    if (isCompleteThemeTokens(tokens)) {
      return { theme: "custom", style: { ...themeTokenStyle(tokens), "--pg-bg": tokens.background } };
    }
  }
  return { theme: PRESETS.has(wedding?.theme) ? wedding.theme : "minimal", style: undefined };
}
