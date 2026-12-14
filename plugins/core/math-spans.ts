/**
 * The one `$…$` / `$$…$$` detector, shared by the Mac TUI (plugins/math) and the phone page (plugins/remote).
 * Pandoc rule so currency stays text: an inline span opens on `$` followed by non-space and closes on `$` after
 * non-space and not before a digit; `\$` is an escape; a blank line ends an inline span. Code spans and fenced code
 * are skipped. A ```latex / ```math / ```tex fence holding only one `$$…$$` counts as that display span.
 */

/** Returns the replacement for one span, or null to keep the span's source as is. */
export type MathReplace = (tex: string, display: boolean, source: string) => string | null;

/** Index of the closing delimiter, skipping `\x` escapes; -1 if none. */
function findClose(s: string, from: number, display: boolean): number {
  for (let j = from; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "\n" && !display && s[j + 1] === "\n") return -1;
    if (c !== "$") continue;
    if (display) { if (s[j + 1] === "$") return j; continue; }
    if (/\s/.test(s[j - 1]) || /\d/.test(s[j + 1] ?? "")) continue;
    return j;
  }
  return -1;
}

/** End of the text that is not math at `i` (an escape, a code span, or one plain char). */
function skipPlain(s: string, i: number): number {
  if (s[i] === "\\") return i + 2;
  if (s[i] !== "`") return i + 1;
  const run = /^`+/.exec(s.slice(i))![0]; // code span: through its matching backtick run
  const end = s.indexOf(run, i + run.length);
  return end < 0 ? i + run.length : end + run.length;
}

/** The math span starting at `i` (a `$`), or the index to resume plain text from. */
function spanAt(s: string, i: number): { open: number; close: number; display: boolean } | number {
  const display = s[i + 1] === "$";
  const open = i + (display ? 2 : 1);
  if (!display && (open >= s.length || /\s/.test(s[open]))) return i + 1;
  const close = findClose(s, open, display);
  if (close < 0 || close === open) return open;
  return { open, close, display };
}

function replaceText(s: string, replace: MathReplace): string {
  let out = "", i = 0;
  while (i < s.length) {
    if (s[i] !== "$") { const j = skipPlain(s, i); out += s.slice(i, j); i = j; continue; }
    const span = spanAt(s, i);
    if (typeof span === "number") { out += s.slice(i, span); i = span; continue; }
    const end = span.close + (span.display ? 2 : 1);
    const source = s.slice(i, end);
    const body = replace(s.slice(span.open, span.close), span.display, source) ?? source;
    if (span.display) { // a display span is its own block
      const before = out.length && !out.endsWith("\n") ? "\n\n" : "";
      const after = end < s.length && s[end] !== "\n" ? "\n\n" : "";
      out += before + body + after;
    } else out += body;
    i = end;
  }
  return out;
}

/** Markdown -> markdown with each math span replaced; fenced code untouched. */
export function replaceMath(markdown: string, replace: MathReplace): string {
  if (!markdown.includes("$")) return markdown;
  const parts = markdown.split(/(^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[ \t]*(?=\n|$)|$))/m);
  let out = "";
  for (let k = 0; k < parts.length; k++) {
    if (k % 3 === 0) out += replaceText(parts[k], replace);
    else if (k % 3 === 1) {
      const m = /^[ \t]*(?:`{3,}|~{3,})(?:latex|math|tex)[ \t]*\n\s*\$\$([\s\S]+?)\$\$\s*\n[ \t]*(?:`{3,}|~{3,})[ \t]*$/.exec(parts[k]);
      // A fence that can't be rendered stays the fence it was.
      out += (m && replace(m[1], true, parts[k])) ?? parts[k];
    }
  }
  return out;
}
