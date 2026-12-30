// Shared parts of preview (types, pieces, memo, tools, screenshots); the router is core.ts.
// File and link preview, one place (brook 11-23 redesign). path -> kind -> handler. Every handler has quick() (a small
// Mac-made picture or text, shown at once), full() (the real content, described as one "view" the phone renders) and an
// original (the plain file, or the link in a new tab). Bytes travel in 1 MB range pieces (`bytes()`), cached on the phone by
// path + mtime + size; video and audio play through the phone's service worker, which answers Safari's Range requests with
// 206 from those pieces, so seeking works and nothing waits for the whole file.
import { quietly } from "../../core/stale.ts";
import { execFile } from "node:child_process";
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { checkRemotePath, type FileRoots, type RemoteFileKind } from "../files/remote-files.ts";

/** One range piece: 1 MB raw is ~1.35 MB sealed, inside the relay's 2 MB frame. */
export const pieceBytes = 1024 * 1024;

export type KindName = "media" | "image" | "doc" | "text" | "web" | "link" | "file";
export interface Target { kind: KindName; fileKind?: RemoteFileKind; path?: string; url?: string; name: string; size: number; mime: string; v: string }
export interface Ctx { roots: FileRoots; width: number; page?: number; markdown?: (text: string, dir: string) => string }
export interface Quick { image?: string; mime?: string; text?: string; title?: string }
export type Full = { view: string; [k: string]: unknown };
export interface Handler { quick(t: Target, ctx: Ctx): Promise<Quick>; full(t: Target, ctx: Ctx): Promise<Full> }

/** Kind of a checked file. */
function kindOf(fileKind: RemoteFileKind, path: string): KindName {
  if (fileKind === "video" || fileKind === "audio") return "media";
  if (fileKind === "image") return "image";
  if (fileKind === "pdf" || fileKind === "word" || fileKind === "slides" || (fileKind === "sheet" && !/\.csv$/i.test(path))) return "doc";
  if (fileKind === "markdown" || fileKind === "text" || fileKind === "sheet") return "text";
  if (fileKind === "web") return "web";
  return "file";
}

/** Resolve what the phone asked for: an allowed file (path) or an http(s) link (url). The version v is the cache key. */
export function resolveTarget(q: { path?: string | null; url?: string | null }, roots: FileRoots = {}): Target | undefined {
  if (q.url) {
    let u: URL; try { u = new URL(q.url); } catch { return undefined; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    return { kind: "link", url: u.href, name: u.hostname, size: 0, mime: "text/html", v: "link" };
  }
  const file = checkRemotePath(q.path, roots);
  if (!file || file.dir) return undefined;
  const st = statSync(file.path);
  return { kind: kindOf(file.kind, file.path), fileKind: file.kind, path: file.path, name: file.name, size: file.size, mime: file.mimeType, v: `${Math.round(st.mtimeMs).toString(36)}-${st.size.toString(36)}` };
}

/** Read [start, start + pieceBytes) of a buffer source. */
export function piece(total: number, start: number, read: (s: number, n: number) => Buffer) {
  const s = Math.max(0, Math.min(Math.floor(start) || 0, total)), n = Math.min(pieceBytes, total - s);
  return { start: s, end: s + n, total, data: read(s, n).toString("base64") };
}
export function readRange(path: string, start: number, length: number): Buffer {
  const out = Buffer.alloc(length); if (!length) return out;
  const fd = openSync(path, "r"); try { readSync(fd, out, 0, length, start); } finally { closeSync(fd); }
  return out;
}

/** Small memo for Mac-made previews (posters, screenshots, page images), keyed by path + version + width. */
const memo = new Map<string, Promise<unknown>>();
export function remember<T>(key: string, make: () => Promise<T>): Promise<T> {
  let hit = memo.get(key) as Promise<T> | undefined;
  if (hit) { memo.delete(key); memo.set(key, hit); return hit; }
  hit = make(); memo.set(key, hit); hit.catch(() => memo.delete(key));
  while (memo.size > 48) memo.delete(memo.keys().next().value!);
  return hit;
}

export const run = (cmd: string, args: string[], timeout = 30_000, maxBuffer = 40_000_000) => new Promise<Buffer>((ok, bad) =>
  execFile(cmd, args, { timeout, maxBuffer, encoding: "buffer" }, quietly((e, out) => e ? bad(e) : ok(out as Buffer))));
/** A tool from PATH, or Homebrew's copy (the hub service may run with a short PATH). */
export async function runTool(name: string, args: string[], timeout?: number) {
  try { return await run(name, args, timeout); }
  catch (e: any) { if (e?.code !== "ENOENT") throw e; return run(`/opt/homebrew/bin/${name}`, args, timeout); }
}

/** Screenshot by headless Chromium on the Mac: a bundled page (html) or a link (url). JPEG plus the page title. */
export type Shooter = (src: { html?: string; url?: string }, width: number) => Promise<{ jpg: Buffer; title: string }>;
const chromiumShot: Shooter = async (src, width) => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width, height: Math.round(width * 0.68) }, deviceScaleFactor: 1 });
    if (src.html !== undefined) await page.setContent(src.html, { waitUntil: "load", timeout: 20_000 }).catch(() => {});
    else await page.goto(src.url!, { waitUntil: "load", timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(800);
    return { jpg: await page.screenshot({ type: "jpeg", quality: 70 }), title: (await page.title().catch(() => "")).slice(0, 200) };
  } finally { await browser.close(); }
};
let shooter: Shooter = chromiumShot;
/** Tests swap the shooter. */
export const setShooter = (s?: Shooter) => { shooter = s ?? chromiumShot; };
export const shoot = (src: { html?: string; url?: string }, width: number) => shooter(src, Math.max(320, Math.min(1600, Math.round(width) || 1180)));

export const clampWidth = (w: unknown, def = 1180) => { const n = Number(w); return Number.isFinite(n) && n > 0 ? Math.max(200, Math.min(2400, Math.round(n))) : def; };

