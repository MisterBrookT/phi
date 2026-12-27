import type { Marked as MarkedParser } from "marked";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { replaceMath } from "../../core/math-spans.ts";
import { renderFitted } from "../../core/mermaid.ts";
import { formatSize, mentionedFolders, resolveMention, type MentionContext } from "../files/remote-files.ts";

/* Every Pi loads this module (index.ts, session/remote-state.ts), but only a phone render needs marked, KaTeX and
   beautiful-mermaid (ELK, ~2 MB): they load on the first render, synchronously, so Pi starts without them
   (tests/remote/flow-startup-imports.test.mjs). */
const load = createRequire(import.meta.url);
const lazy = <T>(spec: string): (() => T) => { let m: T | undefined; return () => m ??= load(fileURLToPath(import.meta.resolve(spec))) as T; };
const marked = lazy<typeof import("marked")>("marked");
const katex = lazy<typeof import("katex")>("katex");
const mermaidSvgLib = lazy<typeof import("beautiful-mermaid")>("beautiful-mermaid");

// Phone column width in monospace cells for the text fallback; wider art scrolls horizontally.
const phoneColumns = 44;

/* Mermaid (brook 12-15: his LR diagram showed as a flat "a -> b" list on the iPad): drawn on the Mac as SVG with
   beautiful-mermaid (ELK layout, no DOM, no network), like KaTeX for math, so the page loads no script. Each diagram
   comes as written and, when it runs sideways, also top-down; a container query scoped to this figure shows the wide one
   only where it fits at >= 80% size. A drawing never shrinks below 70% (13 px labels stay >= 9 px): past that it scrolls.
   Kinds it cannot draw (pie, gantt, mindmap) fall back to box art, then the outline, then the source. */
const MIN_SCALE = 0.7, WIDE_SCALE = 0.8;
const svgCache = new Map<string, string | null>();
function drawSvg(src: string, tag: string): { svg: string; width: number } | undefined {
  let svg: string;
  try { svg = mermaidSvgLib().renderMermaidSVG(src, { transparent: true, padding: 8 }); } catch { return undefined; }
  // Own output is escaped text; refuse anything active anyway (a style value is copied into attributes).
  if (/<(script|foreignObject|image|use|a|iframe)\b|\son\w+\s*=\s*"|href\s*=/i.test(svg)) return undefined;
  const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!box) return undefined;
  const width = Math.ceil(+box[1]);
  svg = svg.replace(/@import url\([^)]*\);|\btext \{ font-family:[^}]*\}|\.mono \{[^}]*\}/g, "") // page fonts, no Google Fonts fetch
    .replace(/^(\s*)svg \{/gm, "$1.diagram svg {") // its <style> is page-wide: keep its variables on diagrams
    .replace(/ id="([^"]+)"/g, ` id="${tag}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#${tag}-$1)`) // ids unique in the page
    .replace(/^<svg [^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box[1]} ${box[2]}" role="img" style="width:min(100%,${width}px);min-width:${Math.ceil(width * MIN_SCALE)}px">`);
  return { svg, width };
}
/* beautiful-mermaid 1.1.3 keeps a node's first mention: `Q --> AG` then `AG[agent<br/>plans]` draws "AG" (Mermaid draws
   the label). Declare such nodes, with their label, right after the header. */
const NODE_DEF = /(?<![\w-])([A-Za-z_][\w-]*)(\[\(|\(\[|\(\(|\[\[|\[|\(|\{)(?:"[^"]*"|[^\]\)\}"]*)(?:\)\]|\]\)|\)\)|\]\]|\]|\)|\})/g;
function labelsFirst(src: string): string {
  const head = /^\s*(?:flowchart|graph)\b[^\n]*\n/.exec(src);
  if (!head) return src;
  const body = src.slice(head[0].length).replace(/^\s*(?:subgraph|classDef|class|style|linkStyle|click|%%).*$/gm, "");
  const late: string[] = [];
  for (const m of body.matchAll(NODE_DEF)) {
    const first = new RegExp(`(?<![\\w-])${m[1]}(?![\\w-])`).exec(body)!.index;
    if (first < m.index! && !late.some(d => d.startsWith(m[1] + m[2][0]))) late.push(m[0]);
  }
  return late.length ? head[0] + late.map(d => "  " + d + "\n").join("") + src.slice(head[0].length) : src;
}
function mermaidSvg(src: string): string | undefined {
  if (svgCache.has(src)) return svgCache.get(src) ?? undefined;
  const id = "dg" + createHash("sha256").update(src).digest("hex").slice(0, 10);
  src = labelsFirst(src);
  const wide = drawSvg(src, id + "w");
  let html: string | undefined;
  if (wide) {
    const flipped = src.replace(/^(\s*(?:flowchart|graph)\s+)(LR|RL)\b/m, (_m, kw, d) => kw + (d === "LR" ? "TD" : "BT"));
    const tall = flipped === src ? undefined : drawSvg(flipped, id + "t");
    const fit = Math.ceil(wide.width * WIDE_SCALE);
    html = !tall || tall.width >= wide.width
      ? `<div class="dg">${wide.svg}</div>`
      : `<style>@container (max-width:${fit - 1}px){.${id}.wide{display:none}}@container (min-width:${fit}px){.${id}.tall{display:none}}</style>`
        + `<div class="dg ${id} wide">${wide.svg}</div><div class="dg ${id} tall">${tall.svg}</div>`;
  }
  svgCache.set(src, html ?? null);
  if (svgCache.size > 100) svgCache.delete(svgCache.keys().next().value!);
  return html;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]!);

// Set only during one synchronous parse: where relative file names in this message may live.
let mentionContext: MentionContext | undefined;
let inlineMode = false;

/* A picture named in a message goes the same way as one Pi viewed with a tool: its bytes are sent to the hub
   with the transcript (media), so the phone shows and opens it at once, with no chunked file download. */
export interface InlineMedia { id: string; mimeType: string; data: string }
const MAX_INLINE = 1_200_000;
const inlineByFile = new Map<string, InlineMedia | null>(), recentMedia = new Map<string, InlineMedia>();
const mimeOf = (p: string) => /\.png$/i.test(p) ? "image/png" : /\.jpe?g$/i.test(p) ? "image/jpeg" : /\.webp$/i.test(p) ? "image/webp" : /\.gif$/i.test(p) ? "image/gif" : undefined;
function inlineImage(path: string): InlineMedia | undefined {
  let key: string; try { const st = statSync(path); key = `${path}:${st.size}:${st.mtimeMs}`; } catch { return undefined; }
  if (inlineByFile.has(key)) return inlineByFile.get(key) ?? undefined;
  let mimeType = mimeOf(path), data: string | undefined;
  try {
    const raw = readFileSync(path);
    if (mimeType && raw.length * 4 / 3 <= MAX_INLINE) data = raw.toString("base64");
    else {
      // Too big for one relay frame (or HEIC/TIFF): a phone-sized JPEG copy, made once per file version.
      const out = execFileSync("/usr/bin/sips", ["-s", "format", "jpeg", "-s", "formatOptions", "70", "-Z", "1600", path, "--out", "/dev/stdout"], { maxBuffer: 16 << 20, stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 });
      if (out.length * 4 / 3 <= MAX_INLINE) { data = out.toString("base64"); mimeType = "image/jpeg"; }
    }
  } catch {}
  const media = data && mimeType ? { id: createHash("sha256").update(mimeType).update(data).digest("hex"), mimeType, data } : undefined;
  inlineByFile.set(key, media ?? null);
  if (inlineByFile.size > 200) inlineByFile.delete(inlineByFile.keys().next().value!);
  return media;
}
/** Pictures rendered from message paths, newest last; the remote plugin uploads them with the transcript. */
export function markdownMedia(): InlineMedia[] { return [...recentMedia.values()]; }
const fileIcons: Record<string, string> = { folder: "📁", pdf: "📕", word: "📝", video: "🎬", audio: "🎵", image: "🖼", sheet: "📊", slides: "📽", markdown: "📄", text: "📄", other: "📎" };
/** A Mac file or folder mentioned in chat becomes a tappable chip, only if it exists and may be served. */
function fileChip(raw: string): string | undefined {
  if (!mentionContext) return undefined;
  // path:line (also path:line:column, path:10-20) opens the file at that line.
  const at = raw.trim().match(/^(.+?):(\d+)(?:[-:]\d+)?$/);
  let file = resolveMention(raw, mentionContext), line = "";
  if (!file && at) { file = resolveMention(at[1], mentionContext); if (file && !file.dir) line = `:${at[2]}`; }
  if (!file) return undefined;
  return `<button type="button" class="file-chip" data-file="${escapeHtml(file.path)}${line}" data-kind="${file.kind}"><span class="file-icon" aria-hidden="true">${fileIcons[file.kind]}</span><span class="file-name">${escapeHtml(file.name)}${line}</span>${file.dir ? "" : `<small>${formatSize(file.size)}</small>`}</button>`;
}

// The rendered HTML is inserted into the phone UI. Never let Markdown supply raw HTML,
// arbitrary protocols, image fetches, or attributes. Conversation images use the
// separate encrypted media path, not Markdown's network-addressable image syntax.
let parser: MarkedParser | undefined;
const makeParser = () => new (marked().Marked)({ renderer: {
  html({ text }) { return escapeHtml(text); },
  link(token) {
    const label = this.parser.parseInline(token.tokens);
    let url: URL;
    try { url = new URL(token.href); } catch { let path = token.href; try { path = decodeURIComponent(path); } catch {} return fileChip(path) ?? label; }
    if (url.protocol === "file:") return fileChip(token.href) ??  `<span class="local-link">${label}<small>Mac only</small></span>`;
    if (!["http:", "https:", "mailto:"].includes(url.protocol)) return fileChip(token.href) ?? label; // "a.ts:12" parses as a URL
    return `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  },
  codespan(token) {
    const raw = token.text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    return fileChip(raw) ?? `<code>${escapeHtml(raw)}</code>`;
  },
  code(token) {
    const language = (token.lang || "").trim().split(/\s+/)[0];
    if (language === "mermaid") {
      const svg = mermaidSvg(token.text);
      if (svg) return `<figure class="diagram drawn" aria-label="Mermaid diagram">${svg}</figure>`;
      try {
        const art = renderFitted(token.text, phoneColumns);
        if (!art.warnings.length && art.plain.length) return `<figure class="diagram" aria-label="Mermaid diagram"><pre>${escapeHtml(art.plain.join("\n"))}</pre></figure>`;
      } catch {}
      return `<figure class="diagram failed"><figcaption>Diagram could not be drawn; source:</figcaption><pre><code>${escapeHtml(token.text)}</code></pre></figure>`;
    }
    return `<pre><code${language ? ` class="language-${escapeHtml(language)}"` : ""}>${escapeHtml(token.text)}</code></pre>`;
  },
  table(token) {
    const cell = (c: any, tag: string) => `<${tag}${c.align ? ` style="text-align:${c.align}"` : ""}>${this.parser.parseInline(c.tokens)}</${tag}>`;
    return `<div class="table-scroll" tabindex="0"><table><thead><tr>${token.header.map((c: any) => cell(c, "th")).join("")}</tr></thead><tbody>${token.rows.map((r: any[]) => `<tr>${r.map(c => cell(c, "td")).join("")}</tr>`).join("")}</tbody></table></div>`;
  },
  image(token) {
    let raw = token.href; try { raw = decodeURIComponent(raw); } catch {}
    const file = mentionContext && !/^[a-z]+:/i.test(raw) ? resolveMention(raw, mentionContext) : undefined;
    if (file && !file.dir && file.kind === "video") return `<video class="md-image md-video" data-src-path="${escapeHtml(file.path)}" controls playsinline preload="metadata" aria-label="${escapeHtml(token.text || file.name)}"></video>`;
    if (file && !file.dir && file.kind === "pdf") return `<img class="md-image md-pdf" data-pdf-path="${escapeHtml(file.path)}" alt="${escapeHtml(token.text || file.name)}">`;
    if (file && !file.dir && file.kind === "image") {
      const m = inlineMode ? inlineImage(file.path) : undefined;
      if (m) {
        recentMedia.delete(m.id); recentMedia.set(m.id, m);
        if (recentMedia.size > 24) recentMedia.delete(recentMedia.keys().next().value!);
        return `<button type="button" class="image-card" data-image="${m.id}" aria-label="View ${escapeHtml(token.text || file.name)}"><span>Loading image…</span></button>`;
      }
      return `<img class="md-image" data-src-path="${escapeHtml(file.path)}" alt="${escapeHtml(token.text || file.name)}">`;
    }
    return `<span class="image-reference">Image: ${escapeHtml(token.text || "untitled")}</span>`;
  },
} });

/* Math (brook 12-03): `$…$` / `$$…$$` render as MathML with KaTeX on the Mac (Safari draws MathML itself: no fonts, no CDN).
   Spans are cut out before Markdown runs (so `\\` rows and `\;` are not eaten as escapes), parsed around as placeholders,
   then put back. Same detector as the Mac TUI (core/math-spans.ts), so currency like $0.60 stays text. */
const MATH_TAG = "phimath";
function protectMath(text: string): { text: string; spans: string[] } {
  const spans: string[] = [];
  const out = replaceMath(text, (tex, display, source) => {
    let html: string;
    try { html = katex().default.renderToString(tex, { displayMode: display, output: "mathml", throwOnError: true, strict: "ignore" }); }
    catch { html = display ? `<pre class="math-raw"><code>${escapeHtml(source.trim())}</code></pre>` : `<code>${escapeHtml(source)}</code>`; }
    spans.push(display ? `<div class="math-display">${html}</div>` : html);
    const tag = `${MATH_TAG}${spans.length - 1}x`;
    return display ? `\n\n${tag}\n\n` : tag;
  });
  return { text: out, spans };
}
function restoreMath(html: string, spans: string[]): string {
  if (!spans.length) return html;
  return html.replace(new RegExp(`(<p>)?${MATH_TAG}(\\d+)x(</p>)?`, "g"), (_m, p, n, q) => {
    const span = spans[+n] ?? "";
    return span.startsWith("<div") && p && q ? span : (p ?? "") + span + (q ?? "");
  });
}

/** With `files`, existing Mac paths in inline code and links render as file chips. */
/** `inline`: chat messages, whose pictures travel with the transcript (see inlineImage). */
export function renderRemoteMarkdown(text: string, files?: MentionContext, o: { inline?: boolean } = {}): string {
  inlineMode = !!o.inline;
  mentionContext = files ? { ...files, dirs: [...(files.dirs ?? []), ...mentionedFolders(text, files)] } : undefined;
  const math = text.includes("$") && !text.includes(MATH_TAG) ? protectMath(text) : { text, spans: [] };
  try { return restoreMath((parser ??= makeParser()).parse(math.text, { async: false }) as string, math.spans); } finally { mentionContext = undefined; inlineMode = false; }
}
