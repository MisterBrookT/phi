import { parse } from "smol-toml";
// @ts-expect-error package.json "imports": node reads the folder, the relay Worker imports each file as text.
import { themeTexts as texts } from "#otty-themes";

// Themes are .ottytheme files (TOML, Otty's theme format), written for phi (brook 12-09: no unlicensed copies). Parsed with smol-toml.
export type OttyTheme = Record<string, any>;
export const themeTexts: Record<string, string> = texts;
export const parseTheme = (text: string): OttyTheme => parse(text) as OttyTheme;
export const themeFiles: Record<string, OttyTheme> = Object.fromEntries(Object.entries(themeTexts).map(([n, t]) => [n, parseTheme(t)]));
