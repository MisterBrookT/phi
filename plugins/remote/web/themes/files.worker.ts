// The relay Worker has no file system: each .ottytheme is imported as text (wrangler rule `Text` for **/*.ottytheme).
// tests/remote/web/flow-theme.test.mjs fails when this list and the folder differ.
// @ts-expect-error text module
import glassDark from "./glass-dark.ottytheme";
// @ts-expect-error text module
import glassLight from "./glass-light.ottytheme";
// @ts-expect-error text module
import floatingCard from "./floating-card.ottytheme";

export const themeTexts: Record<string, string> = { "glass-dark": glassDark, "glass-light": glassLight, "floating-card": floatingCard };
