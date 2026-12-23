// Mac files the phone may open: paths mentioned in chat and the Files panel. Every path the
// phone names is resolved and checked again here; nothing outside home or sensitive is served.
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";


export type RemoteFileKind = "folder" | "pdf" | "word" | "video" | "audio" | "image" | "sheet" | "slides" | "markdown" | "web" | "text" | "other";
export interface RemoteFileInfo { path: string; name: string; kind: RemoteFileKind; size: number; mimeType: string }

const types: Record<string, [RemoteFileKind, string]> = {
  pdf: ["pdf", "application/pdf"],
  docx: ["word", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], doc: ["word", "application/msword"],
  rtf: ["word", "application/rtf"], odt: ["word", "application/vnd.oasis.opendocument.text"], pages: ["word", "application/vnd.apple.pages"],
  mp4: ["video", "video/mp4"], m4v: ["video", "video/mp4"], mov: ["video", "video/quicktime"], webm: ["video", "video/webm"],
  m4a: ["audio", "audio/mp4"], mp3: ["audio", "audio/mpeg"], wav: ["audio", "audio/wav"], aac: ["audio", "audio/aac"],
  png: ["image", "image/png"], jpg: ["image", "image/jpeg"], jpeg: ["image", "image/jpeg"], gif: ["image", "image/gif"], webp: ["image", "image/webp"], heic: ["image", "image/heic"],
  xlsx: ["sheet", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], xls: ["sheet", "application/vnd.ms-excel"], numbers: ["sheet", "application/vnd.apple.numbers"], csv: ["sheet", "text/csv"],
  pptx: ["slides", "application/vnd.openxmlformats-officedocument.presentationml.presentation"], ppt: ["slides", "application/vnd.ms-powerpoint"], key: ["slides", "application/vnd.apple.keynote"],
  html: ["web", "text/html"], htm: ["web", "text/html"],
  md: ["markdown", "text/markdown"], markdown: ["markdown", "text/markdown"],
};
const textExtensions = new Set("txt log json jsonl yaml yml toml ini xml css js mjs cjs ts tsx jsx py rb go rs java kt swift c h cpp hpp cs sh zsh bash sql tex bib r lua php".split(" "));

function fileType(path: string): { kind: RemoteFileKind; mimeType: string } {
  const ext = extname(path).slice(1).toLowerCase();
  const known = types[ext];
  if (known) return { kind: known[0], mimeType: known[1] };
  if (textExtensions.has(ext)) return { kind: "text", mimeType: "text/plain" };
  return { kind: "other", mimeType: "application/octet-stream" };
}

const inside = (root: string, path: string) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);
const secretName = /credential|secret|token|passw(or)?d|api[-_ ]?key|private[-_ ]?key|^id_(rsa|dsa|ecdsa|ed25519)|\.(pem|p12|pfx|keychain|keychain-db|kdbx|gpg|asc)$|(^|[-_. ])keys?([-_. ]|$)/i;

/** Keynote documents use .key too; those are zip files or bundles, never PEM text. */
function keynoteDocument(path: string): boolean {
  if (extname(path).toLowerCase() !== ".key") return false;
  try {
    if (statSync(path).isDirectory()) return true;
    const fd = openSync(path, "r"), head = Buffer.alloc(4);
    try { readSync(fd, head, 0, 4, 0); } finally { closeSync(fd); }
    return head.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  } catch { return false; }
}

/** True when a home-relative path must never reach the phone. */
function refusedPath(real: string, home: string): boolean {
  const parts = relative(home, real).split(sep).filter(Boolean);
  if (parts.some(p => p.startsWith(".") || p.toLowerCase() === "private")) return true;
  if (parts[0] === "Library" && parts[1] === "Keychains") return true;
  if (parts.some((p, i) => secretName.test(p) && !(i === parts.length - 1 && keynoteDocument(real)))) return true;
  return false;
}

export interface FileRoots { home?: string; hubRoot?: string }

/** Resolve a phone- or chat-named path to a real, allowed file or folder inside home. */
export function checkRemotePath(path: unknown, roots: FileRoots = {}): (RemoteFileInfo & { dir: boolean }) | undefined {
  if (typeof path !== "string" || !path || path.includes("\0") || !isAbsolute(path)) return undefined;
  try {
    const configuredHome = roots.home ?? homedir();
    const home = realpathSync(configuredHome);
    if (path.split(sep).some(p => p.startsWith("."))) return undefined;
    // A canonical path returned by the server may differ from the configured home (macOS /var).
    const lexicalHome = !inside(configuredHome, path) && inside(home, path) ? home : configuredHome;
    if (relative(lexicalHome, path).split(sep).some(p => p.toLowerCase() === "private")) return undefined;
    const real = realpathSync(path);
    if (!inside(home, real) || refusedPath(real, home)) return undefined;
    const st = statSync(real);
    const dir = st.isDirectory() && !(extname(real).toLowerCase() === ".key" || extname(real).toLowerCase() === ".pages" || extname(real).toLowerCase() === ".numbers");
    if (!dir && !st.isFile()) return undefined;
    const type = dir ? { kind: "folder" as const, mimeType: "" } : fileType(real);
    return { path: real, name: basename(real) || real, dir, size: dir ? 0 : st.size, ...type };
  } catch { return undefined; }
}

export function listRemoteFiles(path: unknown, roots: FileRoots = {}) {
  const home = realpathSync(roots.home ?? homedir());
  const folder = checkRemotePath(path || home, roots);
  if (!folder?.dir) return undefined;
  let names: string[];
  try { names = readdirSync(folder.path); } catch { return undefined; }
  const entries = names.filter(n => !n.startsWith(".")).flatMap(n => { const e = checkRemotePath(join(folder.path, n), roots); return e ? [{ name: n, path: join(folder.path, n), dir: e.dir, size: e.size, kind: e.kind }] : []; })
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)).slice(0, 1000);
  return { path: folder.path, home, parent: folder.path === home ? undefined : dirname(folder.path), entries };
}

const editableLimit = 1_000_000; // a long essay is ~100 KB; keeps a save inside one relay frame
const sourceHash = (text: string) => createHash("sha256").update(text).digest("hex");

/** Open an existing Markdown or text file as UTF-8 for the phone editor. */
export function readEditable(path: unknown, roots: FileRoots = {}) {
  const file = checkRemotePath(path, roots);
  if (!file || file.dir || (file.kind !== "markdown" && file.kind !== "text")) return { status: 404, error: "This file can't be edited on the phone" } as const;
  if (file.size > editableLimit) return { status: 413, error: `File is too large to edit on the phone (${formatSize(file.size)})` } as const;
  const text = readFileSync(file.path, "utf8");
  return { status: 200, path: file.path, name: file.name, kind: file.kind, text, hash: sourceHash(text) } as const;
}

/** Save phone edits to an existing Markdown or text file. A file that changed since it was opened is
 * refused with 409 unless force is set, so a Mac edit is never silently overwritten. Writes are atomic. */
export function saveEditable(input: { path?: unknown; text?: unknown; hash?: unknown; force?: unknown }, roots: FileRoots = {}) {
  if (typeof input.text !== "string" || Buffer.byteLength(input.text) > editableLimit) return { status: 400, error: "Invalid or oversized text" } as const;
  const opened = readEditable(input.path, roots);
  if (opened.status !== 200) return { status: 404, error: "This file can't be saved from the phone" } as const;
  if (input.force !== true && input.hash !== opened.hash) return { status: 409, error: "This file changed on the Mac since you opened it", hash: opened.hash } as const;
  const tmp = join(dirname(opened.path), `.${opened.name}.phi-${process.pid}-${Date.now()}`);
  writeFileSync(tmp, input.text, { mode: statSync(opened.path).mode });
  renameSync(tmp, opened.path);
  return { status: 200, path: opened.path, hash: sourceHash(input.text) } as const;
}

const safeName = (name: unknown) => typeof name === "string" && /^[^/\\\0:]{1,120}$/.test(name.trim()) && !name.trim().startsWith(".") ? name.trim() : undefined;

/** Create a new, empty Markdown or text file in an allowed folder. Never overwrites. */
export function createEditable(input: { dir?: unknown; name?: unknown }, roots: FileRoots = {}) {
  const folder = checkRemotePath(input.dir, roots);
  let name = safeName(input.name);
  if (!folder?.dir || !name) return { status: 400, error: "Choose a folder and a file name" } as const;
  if (!/\.(md|markdown|txt)$/i.test(name)) name += ".md";
  const path = join(folder.path, name);
  if (existsSync(path)) return { status: 409, error: `${name} already exists` } as const;
  writeFileSync(path, "", { flag: "wx" });
  const file = checkRemotePath(path, roots);
  return file ? { status: 200, path: file.path, name: file.name, kind: file.kind } as const : { status: 400, error: "That file can't be created here" } as const;
}

const imageUploadLimit = 1_200_000; // fits one relay frame after base64
/** Save a phone photo next to a Markdown file, Typora style: `slug.md` → `slug.assets/name`. */
export function saveMarkdownImage(input: { path?: unknown; name?: unknown; data?: unknown }, roots: FileRoots = {}) {
  const doc = checkRemotePath(input.path, roots);
  const name = safeName(input.name);
  if (!doc || doc.dir || doc.kind !== "markdown" || !name || !/\.(png|jpe?g|gif|webp)$/i.test(name) || typeof input.data !== "string") return { status: 400, error: "Invalid image" } as const;
  const bytes = Buffer.from(input.data, "base64");
  if (!bytes.length || bytes.length > imageUploadLimit) return { status: 413, error: "Image is too large" } as const;
  const folderName = doc.name.replace(/\.(md|markdown)$/i, "") + ".assets";
  const folder = join(dirname(doc.path), folderName);
  mkdirSync(folder, { recursive: true });
  const dot = name.lastIndexOf(".");
  let file = name, n = 1;
  while (existsSync(join(folder, file))) file = `${name.slice(0, dot)}-${++n}${name.slice(dot)}`;
  writeFileSync(join(folder, file), bytes, { flag: "wx" });
  return { status: 200, path: join(folder, file), markdown: `![](${encodeURI(folderName + "/" + file)})` } as const;
}

/** A file sent from the phone composer: saved under a dated name in the uploads folder, never overwriting. */
export function saveUpload(input: { name?: unknown; data?: unknown }, dir: string) {
  const name = safeName(input.name);
  if (!name || typeof input.data !== "string") return { status: 400, error: "Invalid file" } as const;
  const bytes = Buffer.from(input.data, "base64");
  if (!bytes.length || bytes.length > imageUploadLimit) return { status: 413, error: "File is too large (limit 1.2 MB)" } as const;
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const dot = name.lastIndexOf(".") > 0 ? name.lastIndexOf(".") : name.length;
  let file = `${stamp}-${name}`, n = 1;
  while (existsSync(join(dir, file))) file = `${stamp}-${name.slice(0, dot)}-${++n}${name.slice(dot)}`;
  writeFileSync(join(dir, file), bytes, { flag: "wx" });
  return { status: 200, path: join(dir, file) } as const;
}

const chunkUploadLimit = 200_000_000; // a few minutes of phone video
const chunkLimit = 1_000_000; // raw bytes per chunk: fits one relay frame after base64
/** One piece of a large phone upload (video or file): appended to `.upload-<id>.part`, renamed to the dated name on the last piece.
 *  Pieces arrive in order (index = pieces already stored); partials older than a day are swept. */
export function saveUploadChunk(input: { upload?: unknown; index?: unknown; last?: unknown; name?: unknown; size?: unknown; data?: unknown }, dir: string) {
  const name = safeName(input.name), id = typeof input.upload === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(input.upload) ? input.upload : undefined;
  const index = Number(input.index);
  if (!name || !id || !Number.isInteger(index) || index < 0 || typeof input.data !== "string") return { status: 400, error: "Invalid file" } as const;
  if (Number(input.size) > chunkUploadLimit) return { status: 413, error: "File is too large (limit 200 MB)" } as const;
  const bytes = Buffer.from(input.data, "base64");
  if (!bytes.length || bytes.length > chunkLimit) return { status: 413, error: "Piece is too large" } as const;
  mkdirSync(dir, { recursive: true });
  const part = join(dir, `.upload-${id}.part`), meta = part + ".n";
  if (index === 0) {
    try { for (const f of readdirSync(dir)) if (f.startsWith(".upload-") && Date.now() - statSync(join(dir, f)).mtimeMs > 86_400_000) unlinkSync(join(dir, f)); } catch {}
    writeFileSync(part, ""); writeFileSync(meta, "0");
  }
  const stored = existsSync(meta) ? Number(readFileSync(meta, "utf8")) : -1;
  if (stored !== index) return { status: 409, error: "Upload interrupted. Try again." } as const;
  if (statSync(part).size + bytes.length > chunkUploadLimit) { unlinkSync(part); unlinkSync(meta); return { status: 413, error: "File is too large (limit 200 MB)" } as const; }
  appendFileSync(part, bytes); writeFileSync(meta, String(index + 1));
  if (input.last !== true) return { status: 200, received: index + 1 } as const;
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const dot = name.lastIndexOf(".") > 0 ? name.lastIndexOf(".") : name.length;
  let file = `${stamp}-${name}`, n = 1;
  while (existsSync(join(dir, file))) file = `${stamp}-${name.slice(0, dot)}-${++n}${name.slice(dot)}`;
  renameSync(part, join(dir, file)); unlinkSync(meta);
  return { status: 200, path: join(dir, file) } as const;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export interface MentionContext extends FileRoots { cwd?: string; dirs?: string[] }
const looksRelative = (s: string) => !/[\n\r\t]/.test(s) && s.length < 300 && !/^[a-z]+:/i.test(s) && (/\.[A-Za-z0-9]{1,8}$/.test(s) || s.endsWith("/"));

/** Resolve a chat mention (absolute, ~/, file:// or a relative name) to an allowed existing path. */
export function resolveMention(raw: string, context: MentionContext): (RemoteFileInfo & { dir: boolean }) | undefined {
  let text = raw.trim().replace(/[，。,;:：]$/, "");
  if (!text) return undefined;
  const home = context.home ?? homedir();
  if (/^file:\/\//i.test(text)) { try { text = decodeURIComponent(new URL(text).pathname); } catch { return undefined; } }
  if (text === "~" || text.startsWith("~/")) return checkRemotePath(join(home, text.slice(1)), context);
  if (text.startsWith("/")) return existsSync(text) ? checkRemotePath(text, context) : undefined;
  if (!looksRelative(text)) return undefined;
  for (const base of [...(context.dirs ?? []), ...(context.cwd ? [context.cwd] : [])]) {
    const full = join(base, text);
    if (existsSync(full)) { const found = checkRemotePath(full, context); if (found) return found; }
  }
  return undefined;
}

/** Folders written anywhere in a message (e.g. "文件夹：~/Desktop/X/") that relative names may live in. */
export function mentionedFolders(text: string, context: MentionContext): string[] {
  const dirs: string[] = [];
  for (const m of text.matchAll(/(?:file:\/\/)?(?:~|\/Users)\/[^\s`'"<>|()\[\]，。；、]*/g)) {
    const found = resolveMention(m[0], context);
    if (found?.dir && !dirs.includes(found.path)) dirs.push(found.path);
  }
  return dirs;
}
