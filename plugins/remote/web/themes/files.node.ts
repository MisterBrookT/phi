import { readdirSync, readFileSync } from "node:fs";

// Mac / tests: every *.ottytheme in this folder, read at load (drop a file here to add a theme).
const dir = new URL("./", import.meta.url);
export const themeTexts: Record<string, string> = Object.fromEntries(readdirSync(dir).filter(f => f.endsWith(".ottytheme")).sort().map(f => [f.slice(0, -10), readFileSync(new URL(f, dir), "utf8")]));
