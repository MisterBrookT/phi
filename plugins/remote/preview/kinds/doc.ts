// Documents (brook 11-23 redesign): PDF and slides as page images (LibreOffice turns pptx into PDF, Poppler renders pages),
// Word/RTF/ODT as sanitized HTML (textutil), Excel sheets as tables from Quick Look (other sheets: LibreOffice). quick: the first page from macOS
// Quick Look, at once. full: one ready-to-show version.
import { quietly } from "../../../core/stale.ts";
import { execFile as execFileCallback } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, copyFile, readFile, rm, stat } from "node:fs/promises";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { checkRemotePath, type FileRoots } from "../../files/remote-files.ts";
import { execFile as execFileRaw } from "node:child_process";
import { remember, run as runCmd, type Handler } from "../shared.ts";

const fileLimit = (_kind: string) => 20 * 1024 * 1024;
const keptTags = new Set("p br b strong i em u s strike h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tfoot tr td th blockquote pre code sub sup hr div span".split(" "));
/** Allowlist HTML: known tags only, no attributes except numeric colspan/rowspan, no scripts, styles or resources. */
export function sanitizeDocumentHtml(html: string): string {
  const body = html.replace(/<(script|style|head|title|iframe|object|svg|math|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  return body.replace(/<[^>]*>?/g, tag => {
    const m = tag.match(/^<(\/?)([a-zA-Z0-9]+)([^>]*)>$/);
    if (!m) return "";
    const name = m[2].toLowerCase();
    if (!keptTags.has(name)) return "";
    if (m[1]) return `</${name}>`;
    const spans = [...m[3].matchAll(/\b(colspan|rowspan)\s*=\s*["']?(\d{1,3})/gi)].map(a => ` ${a[1].toLowerCase()}="${a[2]}"`).join("");
    return `<${name}${spans}>`;
  }).replace(/<p><span><br><\/span><\/p>|<p><span><\/span><br><\/p>/g, "");
}

/** macOS textutil turns Word, RTF and OpenDocument text into HTML without extra dependencies. */
export function convertDocument(path: string): Promise<string> {
  return new Promise((resolve, reject) => execFileRaw("textutil", ["-convert", "html", "-stdout", path], { timeout: 20_000, maxBuffer: 20_000_000 },
    (error, stdout) => error ? reject(Error("This document cannot be previewed on the Mac")) : resolve(sanitizeDocumentHtml(stdout))));
}



const execFile = promisify(execFileCallback);
type Runner = (command: string, args: string[], options: { timeout: number; maxBuffer: number }) => Promise<{ stdout: string | Buffer; stderr?: string | Buffer }>;
const defaultRunner: Runner = (command, args, options) => execFile(command, args, options);
const maxPages = 200;
async function convertSlides(runner: Runner, directory: string, source: string) {
  const args = [`-env:UserInstallation=${pathToFileURL(join(directory, 'profile')).href}`, '--headless', '--convert-to', 'pdf', '--outdir', directory, source];
  try {
    await runner('/Applications/LibreOffice.app/Contents/MacOS/soffice', args, { timeout: 90_000, maxBuffer: 1_000_000 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') failure(error, 'LibreOffice');
    await run(runner, 'soffice', args, 90_000);
  }
}
const maxImageBytes = 740_000;
const cache = new Map<string, { directory: string; pdf: string; pages: number; ratio?: number }>();
const pending = new Map<string, Promise<{ directory: string; pdf: string; pages: number; ratio?: number }>>();
const activeRenders = new Map<string, number>();
process.once("exit", quietly(() => { for (const entry of cache.values()) rmSync(entry.directory, { recursive: true, force: true }); }));

function failure(error: unknown, action: string): never {
  const message = String(error);
  if (/encrypted|password|incorrect password/i.test(message)) throw Error("This document is password-protected and cannot be previewed");
  if ((error as NodeJS.ErrnoException)?.code === 'ENOENT' || /ENOENT/.test(message)) throw Error(`Preview converter unavailable (${action}); install Poppler or LibreOffice`);
  if ((error as NodeJS.ErrnoException)?.code === 'ETIMEDOUT' || (error as { killed?: boolean })?.killed || /timed out|ETIMEDOUT/.test(message)) throw Error("Document preview timed out");
  throw Error(`Cannot preview this document: ${action} failed or the file is corrupt`);
}

async function run(runner: Runner, command: string, args: string[], timeout = 20_000) {
  try { return await runner(command, args, { timeout, maxBuffer: 1_000_000 }); }
  catch (error) { failure(error, command); }
}

async function prepare(path: string, slides: boolean, runner: Runner) {
  const directory = await mkdtemp(join(tmpdir(), "phi-document-preview-"));
  try {
    let pdf = path;
    if (slides) {
      const source = join(directory, `source${path.toLowerCase().endsWith(".pptx") ? ".pptx" : ".ppt"}`);
      pdf = join(directory, "source.pdf");
      await copyFile(path, source);
      await convertSlides(runner, directory, source);
      try {
        const output = await stat(pdf);
        if (!output.isFile() || output.size === 0) throw Error('empty output');
      } catch {
        throw Error('Cannot preview this document: LibreOffice conversion failed or produced no PDF');
      }
    }
    const info = await run(runner, "pdfinfo", [pdf]);
    const text = String(info.stdout);
    if (/Encrypted:\s+yes/i.test(text)) throw Error("This document is password-protected and cannot be previewed");
    const pages = Number(text.match(/^Pages:\s*(\d+)\s*$/m)?.[1]);
    if (!Number.isInteger(pages) || pages < 1) throw Error("Cannot preview this document: invalid PDF page count");
    if (pages > maxPages) throw Error(`Document has too many pages to preview (maximum ${maxPages})`);
    // The first page's shape, so its place on the phone has the right size before the picture.
    const size = text.match(/^Page size:\s*([\d.]+) x ([\d.]+)/m), turned = /^Page rot:\s*(90|270)\s*$/m.test(text);
    const ratio = size ? Math.round((turned ? Number(size[2]) / Number(size[1]) : Number(size[1]) / Number(size[2])) * 1000) / 1000 : undefined;
    return { directory, pdf, pages, ratio };
  } catch (error) { await rm(directory, { recursive: true, force: true }); throw error; }
}

/** Resolve the source again on every request; cached exports are keyed by real path and stat. */
/** Page width in pixels: the phone asks for its own width x devicePixelRatio (sharp on retina); clamped so a page fits one relay frame. */
const pageWidth = (width: unknown) => { const n = typeof width === "string" && /^\d{1,5}$/.test(width) ? Number(width) : 1100; return Math.min(1600, Math.max(400, n)); };
export async function previewRemoteDocument(path: unknown, page: unknown, roots: FileRoots = {}, runner: Runner = defaultRunner, width: unknown = null) {
  const file = checkRemotePath(path, roots);
  if (!file || file.dir || !["pdf", "slides"].includes(file.kind) || !/\.(pdf|pptx?)$/i.test(file.path)) return { status: 404, error: "no preview for this file" };
  if (file.size > fileLimit(file.kind)) return { status: 413, error: "File is too large to preview on the phone" };
  return pdfPages(file.path, file.kind === "slides", page, runner, width, file.name);
}

/** Page count or one page image of a checked PDF/slides file (also a PDF the Mac downloaded for a web link, kinds/reader.ts). */
export async function pdfPages(path: string, slides: boolean, page: unknown, runner: Runner = defaultRunner, width: unknown = null, name = path) {
  const file = { path, kind: slides ? "slides" : "pdf", name };
  if (page !== null && (typeof page !== "string" || !/^[1-9]\d*$/.test(page) || Number(page) > maxPages)) return { status: 400, error: "Invalid page number" };
  try {
    const st = await stat(file.path);
    if (st.size > fileLimit(file.kind)) return { status: 413, error: "File is too large to preview on the phone" };
    const key = `${file.path}\0${st.size}\0${st.mtimeMs}\0${st.ino}`;
    let entry = cache.get(key);
    if (!entry) {
      let task = pending.get(key);
      if (!task) {
        task = prepare(file.path, file.kind === "slides", runner);
        pending.set(key, task);
      }
      try { entry = await task; } finally { pending.delete(key); }
      cache.set(key, entry);
      while (cache.size > 4) {
        const oldest = [...cache.keys()].find(k => k !== key && !activeRenders.get(cache.get(k)!.directory));
        if (!oldest) break;
        const evicted = cache.get(oldest)!;
        cache.delete(oldest);
        await rm(evicted.directory, { recursive: true, force: true });
      }
    }
    if (page === null) return { status: 200, kind: "pages", pages: entry.pages, ratio: entry.ratio, name: file.name, path: file.path };
    const n = Number(page);
    if (n > entry.pages) return { status: 400, error: "Page is outside this document" };
    const prefix = join(entry.directory, `page-${n}-${randomUUID()}`);
    activeRenders.set(entry.directory, (activeRenders.get(entry.directory) ?? 0) + 1);
    try {
      // Width, not the longer side: a portrait page at 1100 "scale-to" was only 850px wide, blurry on a retina iPad.
      // optimize and progressive cost a few ms on the Mac and take 14% off the same picture: the relay is the slow part.
      // A dense page that comes out too big is re-rendered smaller instead of failing.
      let data: Buffer | undefined;
      for (const [w, q] of [[pageWidth(width), 72], [1100, 60], [800, 55]] as const) {
        await run(runner, "pdftoppm", ["-f", String(n), "-l", String(n), "-singlefile", "-scale-to-x", String(w), "-scale-to-y", "-1", "-jpeg", "-jpegopt", `quality=${q},optimize=y,progressive=y`, entry.pdf, prefix]);
        data = await readFile(`${prefix}.jpg`);
        if (data.length <= maxImageBytes) break;
      }
      if (!data || data.length > maxImageBytes) return { status: 413, error: "Preview page is too large" };
      if (data[0] !== 0xff || data[1] !== 0xd8) throw Error("Invalid rendered JPEG");
      return { status: 200, page: n, pages: entry.pages, ratio: entry.ratio, mimeType: "image/jpeg", data: data.toString("base64") };
    } finally {
      await rm(`${prefix}.jpg`, { force: true });
      const remaining = (activeRenders.get(entry.directory) ?? 1) - 1;
      if (remaining) activeRenders.set(entry.directory, remaining); else activeRenders.delete(entry.directory);
    }
  } catch (error) { return { status: 415, error: error instanceof Error ? error.message : "This document cannot be previewed" }; }
}

/** Quick Look stops at this many rows and columns per sheet without saying so. */
const quickLookRows = 4096, quickLookColumns = 256;
/** An Excel file as Quick Look's own tables, one per sheet under its name; undefined when it has none or may have cut one off. */
async function quickLookSheets(source: string, directory: string, runner: Runner): Promise<string | undefined> {
  try { await runner("qlmanage", ["-p", "-o", directory, source], { timeout: 20_000, maxBuffer: 1_000_000 }); } catch { return undefined; }
  const out = join(directory, `${basename(source)}.qlpreview`), page = (name: string) => readFile(join(out, basename(name)), "utf8").catch(() => "");
  const main = await page("Preview.html");
  const tabs = [...main.matchAll(/<div class="TabHeader">([^<]*)<\/div><a href="([^"]+)">/g)];
  const sheets = tabs.length ? await Promise.all(tabs.map(async m => ({ title: `<h3>${m[1]}</h3>`, html: await page(m[2]!) }))) : [{ title: "", html: main }];
  for (const { html } of sheets) {
    if (!/<table\b/.test(html)) return undefined;
    if ((html.match(/<tr\b/g) ?? []).length >= quickLookRows || (html.match(/<col\b/g) ?? []).length >= quickLookColumns) return undefined;
  }
  return sheets.map(s => s.title + s.html).join("\n");
}

async function libreOfficeSheets(source: string, directory: string, runner: Runner): Promise<string> {
  const args = [`-env:UserInstallation=${pathToFileURL(join(directory, 'profile')).href}`, '--headless', '--convert-to', 'html', '--outdir', directory, source];
  try { await runner('/Applications/LibreOffice.app/Contents/MacOS/soffice', args, { timeout: 90_000, maxBuffer: 1_000_000 }); }
  catch (error) { if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') failure(error, 'LibreOffice'); await run(runner, 'soffice', args, 90_000); }
  return readFile(join(directory, "source.html"), "utf8").catch(() => { throw Error("Cannot preview this spreadsheet: LibreOffice produced no table"); });
}

/** Spreadsheets as plain sanitized tables, every sheet one table (brook 11-23). Excel files come from Quick Look: LibreOffice
 *  took 10 to 93 s on a Mac short of memory, over its 90 s limit (12-24). It still does .numbers and .csv, and sheets Quick Look would cut.
 *  @public the runner is a test seam */
export async function previewSheet(path: unknown, roots: FileRoots = {}, runner: Runner = defaultRunner) {
  const file = checkRemotePath(path, roots);
  if (!file || file.dir || file.kind !== "sheet") return { status: 404, error: "no preview for this file" };
  if (file.size > 10 * 1024 * 1024) return { status: 413, error: "File is too large to preview on the phone" };
  const directory = await mkdtemp(join(tmpdir(), "phi-sheet-preview-"));
  try {
    const ext = file.path.match(/\.[^.]+$/)?.[0].toLowerCase() ?? ".xlsx";
    const source = join(directory, "source" + ext);
    await copyFile(file.path, source);
    const raw = (/^\.xlsx?$/.test(ext) ? await quickLookSheets(source, directory, runner) : undefined) ?? await libreOfficeSheets(source, directory, runner);
    const html = sanitizeDocumentHtml(raw.replace(/<a [^>]*>|<\/a>/gi, ""));
    if (Buffer.byteLength(html) > 1_000_000) return { status: 413, error: "Preview is too large; download the original" };
    return { status: 200, path: file.path, name: file.name, html };
  } catch (error) { return { status: 415, error: error instanceof Error ? error.message : "This spreadsheet cannot be previewed" }; }
  finally { await rm(directory, { recursive: true, force: true }); }
}

/** First page (or a thumbnail) from macOS Quick Look, PNG. */
export async function qlThumb(path: string, size: number): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "phi-ql-"));
  try {
    await runCmd("qlmanage", ["-t", "-s", String(size), "-o", dir, path], 20_000);
    const { readdir } = await import("node:fs/promises");
    const f = (await readdir(dir)).find(n => n.endsWith(".png"));
    if (!f) throw Error("no Quick Look thumbnail");
    return await readFile(join(dir, f));
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export const doc: Handler = {
  async quick(t, ctx) { const png = await remember(`ql:${t.path}:${t.v}:${Math.min(800, ctx.width)}`, () => qlThumb(t.path!, Math.min(800, ctx.width))); return { image: png.toString("base64"), mime: "image/png" }; },
  async full(t, ctx) {
    if (t.fileKind === "pdf" || t.fileKind === "slides") {
      const r: any = await previewRemoteDocument(t.path, ctx.page ? String(ctx.page) : null, ctx.roots, undefined, String(ctx.width));
      if (r.status !== 200) return { view: "error", error: r.error };
      return ctx.page ? { view: "page", page: r.page, pages: r.pages, ratio: r.ratio, image: r.data, mime: r.mimeType } : { view: "pages", pages: r.pages, ratio: r.ratio, label: t.fileKind === "slides" ? "Slide" : "Page" };
    }
    if (t.fileKind === "sheet") { const r: any = await previewSheet(t.path, ctx.roots); return r.status === 200 ? { view: "html", html: r.html, sheet: true } : { view: "error", error: r.error }; }
    if (t.size > 10 * 1024 * 1024) return { view: "error", error: "Too large to preview on the phone" };
    const html = await convertDocument(t.path!).catch(() => undefined);
    if (html === undefined) return { view: "error", error: "This document cannot be previewed" };
    if (Buffer.byteLength(html) > 1_000_000) return { view: "error", error: "Preview is too large; download the original" };
    return { view: "html", html };
  },
};
