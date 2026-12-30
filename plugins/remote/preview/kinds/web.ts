// HTML files from the Mac run as real pages on the phone, over any network (brook 11-23: "one code path that works on
// any network"; he is on the relay most of the time). The Mac bundles the page into ONE self-contained HTML file: every
// relative asset is inlined (scripts and ES modules as data: URLs behind an importmap, CSS and its url()s, images, fonts).
// The bundle travels over the same chunked file channel as every other preview, then runs in a sandboxed frame
// (remote/web/web-frame.ts). A screenshot rendered on the Mac by headless Chromium shows at once and stays if the bundle cannot run.
// A bundle above webBundleLimit is made again without its large pictures (web-pics.ts), in a process of its own (web-build.ts);
// the phone then asks for each picture near its view (as=pic).
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep, isAbsolute } from "node:path";
import { checkRemotePath, type FileRoots } from "../../files/remote-files.ts";
import { remember, run, shoot, type Quick, type Full, type Handler } from "../shared.ts";
import { fileURLToPath } from "node:url";
import { type PicList, type PicTaker, readPic } from "./web-pics.ts";

/** A bundle above this leaves its large pictures on the Mac; still above it without them, it is not sent. */
export const webBundleLimit = 30 * 1024 * 1024;
const types: Record<string, string> = {
  js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png",
  jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon", avif: "image/avif", wasm: "application/wasm",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav",
  glb: "model/gltf-binary", gltf: "model/gltf+json", bin: "application/octet-stream", txt: "text/plain", csv: "text/csv",
};
const typeOf = (p: string) => types[extname(p).slice(1).toLowerCase()] ?? "application/octet-stream";
const isRelative = (u: string) => !!u && !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u.trim());

class TooBig extends Error {}
/** Build the bundle for one HTML file. Only files inside the page's folder (and allowed by checkRemotePath) are inlined.
 * max: stop with TooBig when the bundle would be about this large. taker: large pictures go to it, not into the bundle. */
export function bundleWebPage(htmlPath: string, roots: FileRoots = {}, { max = Infinity, taker }: { max?: number; taker?: PicTaker } = {}) {
  let size = statSync(htmlPath).size;
  const room = () => { if (size > max) throw new TooBig(); };
  room();
  const root = dirname(htmlPath);
  const missing: string[] = [];
  const read = (from: string, ref: string): { path: string; data: Buffer } | undefined => {
    let rel: string; try { rel = decodeURIComponent(ref.split(/[?#]/)[0]); } catch { return undefined; }
    const full = rel.startsWith("/") ? join(root, rel) : resolve(dirname(from), rel);
    const back = relative(root, full);
    if (!back || back.startsWith("..") || isAbsolute(back) || back.split(sep).includes("..")) { missing.push(ref); return undefined; }
    const file = checkRemotePath(full, roots);
    if (!file || file.dir) { missing.push(ref); return undefined; }
    size += file.size * 4 / 3; room();
    return { path: file.path, data: readFileSync(file.path) };
  };
  const dataUrl = (type: string, data: Buffer) => `data:${type};base64,${data.toString("base64")}`;
  const asset = (from: string, ref: string) => { if (!isRelative(ref)) return ref; const f = read(from, ref); return f ? dataUrl(typeOf(f.path), f.data) : ref; };
  const picture = (from: string, ref: string) => { const f = taker && isRelative(ref) ? read(from, ref) : undefined; return f ? taker!.file(f.path, typeOf(f.path), f.data) ?? dataUrl(typeOf(f.path), f.data) : asset(from, ref); };
  const script = (f: { path: string; data: Buffer }) => taker ? taker.script(f.path, f.data) : f.data.toString("utf8");
  const css = (from: string, text: string): string => text
    .replace(/@import\s+(?:url\()?\s*(['"]?)([^'")\s]+)\1\s*\)?\s*;/g, (m, _q, ref) => { if (!isRelative(ref)) return m; const f = read(from, ref); return f ? css(f.path, f.data.toString("utf8")) : m; })
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, ref) => isRelative(ref) ? `url(${q}${asset(from, ref)}${q})` : m);

  // Modules: every relative import becomes the bare key "phi:/<path in folder>"; one importmap maps each key to a data: URL
  // (a data: module cannot resolve relative specifiers itself). The page's own importmap is folded in.
  let pageMap: { imports: Record<string, string>; scopes?: unknown } = { imports: {} };
  const html0 = taker ? taker.html(htmlPath, readFileSync(htmlPath)) : readFileSync(htmlPath, "utf8");
  for (const m of html0.matchAll(/<script\b[^>]*type\s*=\s*["']?importmap["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const v = JSON.parse(m[1]); Object.assign(pageMap.imports, v?.imports ?? {}); } catch {}
  }
  const modules = new Map<string, string>(); // key -> data URL
  const keyOf = (full: string) => "phi:/" + relative(root, full).split(sep).map(encodeURIComponent).join("/");
  const resolveSpec = (from: string, spec: string): string | undefined => {
    if (isRelative(spec) && /^(\.{1,2}\/|\/)/.test(spec)) return loadModule(from, spec);
    // Bare: the page's importmap (exact, then longest prefix ending in "/").
    const exact = pageMap.imports[spec];
    if (typeof exact === "string") return isRelative(exact) ? loadModule(htmlPath, exact) : undefined;
    const prefix = Object.keys(pageMap.imports).filter(k => k.endsWith("/") && spec.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    if (prefix && isRelative(pageMap.imports[prefix])) return loadModule(htmlPath, pageMap.imports[prefix] + spec.slice(prefix.length));
    return undefined;
  };
  const rewrite = (from: string, code: string) => code.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*|\bexport\s*\*\s*from\s*)(['"])([^'"\n]+)\2/g, (m, lead, q, spec) => {
    const key = resolveSpec(from, spec); return key ? `${lead}${q}${key}${q}` : m;
  });
  const loadModule = (from: string, ref: string): string | undefined => {
    const f = read(from, ref); if (!f) return undefined;
    const key = keyOf(f.path);
    if (modules.has(key)) return key;
    modules.set(key, "");
    if (/\.(m?js)$/i.test(f.path)) modules.set(key, dataUrl("text/javascript", Buffer.from(rewrite(f.path, script(f)))));
    else modules.set(key, dataUrl(typeOf(f.path), f.data));
    return key;
  };

  let html = html0
    .replace(/<script\b[^>]*type\s*=\s*["']?importmap["']?[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<base\b[^>]*>/gi, "")
    .replace(/<link\b([^>]*)>/gi, (m, attrs) => {
      const href = attrs.match(/\bhref\s*=\s*(["'])(.*?)\1/i)?.[2];
      if (!href || !isRelative(href)) return m;
      if (/\brel\s*=\s*["']?stylesheet/i.test(attrs)) { const f = read(htmlPath, href); return f ? `<style>${css(f.path, f.data.toString("utf8"))}</style>` : m; }
      if (/\brel\s*=\s*["']?modulepreload/i.test(attrs)) return "";
      return m.replace(href, asset(htmlPath, href));
    })
    .replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_m, a, body) => `<style${a}>${css(htmlPath, body)}</style>`)
    .replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (m, attrs, body) => {
      const isModule = /\btype\s*=\s*["']?module/i.test(attrs);
      const src = attrs.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2];
      const rest = attrs.replace(/\s*\bsrc\s*=\s*(["']).*?\1/i, "");
      if (src && isRelative(src)) {
        if (isModule) { const key = loadModule(htmlPath, src); return key ? `<script${rest}>import ${JSON.stringify(key)};</script>` : m; }
        const f = read(htmlPath, src); return f ? `<script${rest}>${script(f).replace(/<\/script/gi, "<\\/script")}</script>` : m;
      }
      return isModule ? `<script${attrs}>${rewrite(htmlPath, body)}</script>` : m;
    })
    .replace(/(<(?:img|source|video|audio|input|track|embed|object|image)\b[^>]*?\s(?:src|poster|data|href|xlink:href)\s*=\s*)(["'])(.*?)\2/gi, (_m, lead, q, ref) => `${lead}${q}${/^<img\b[\s\S]*\ssrc\s*=\s*$/i.test(lead) ? picture(htmlPath, ref) : asset(htmlPath, ref)}${q}`)
    .replace(/(\sstyle\s*=\s*)(["'])(.*?)\2/gi, (_m, lead, q, body) => `${lead}${q}${css(htmlPath, body)}${q}`);
  if (modules.size) {
    const map = `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(modules) }).replace(/</g, "\\u003c")}</script>`;
    html = /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, h => h + map) : map + html;
  }
  return { html, modules: modules.size, missing: [...new Set(missing)] };
}

/** What web-build.ts says about a bundle: pics when its large pictures were left out, then v covers them too. */
export interface BuiltPage { missing: string[]; pics?: PicList; v?: string }
interface Bundle { data: Buffer; missing: string[]; v: string; pics?: PicList; tooLarge?: boolean }
const tooLarge = "This page is too large to show here. Use Download original.";
const versionOf = (data: Buffer) => createHash("sha256").update(data).digest("hex").slice(0, 12) + "-" + data.length;

async function buildApart(path: string, roots: FileRoots): Promise<Bundle> {
  const out = await run(process.execPath, [fileURLToPath(new URL("./web-build.ts", import.meta.url)), path, JSON.stringify(roots)], 60_000, 200 * 1024 * 1024)
    .catch((e: Error & { code?: unknown }) => { if (e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" || /ERR_STRING_TOO_LONG/.test(e.message)) return undefined; throw Error("The Mac could not prepare this page"); });
  if (!out) return { data: Buffer.alloc(0), missing: [], v: "", tooLarge: true };
  const line = out.indexOf(10), head = JSON.parse(out.toString("utf8", 0, line)) as BuiltPage, data = out.subarray(line + 1);
  return { data, missing: head.missing, pics: head.pics, v: head.v ?? versionOf(data), tooLarge: data.length > webBundleLimit };
}
async function build(path: string, roots: FileRoots): Promise<Bundle> {
  try {
    const b = bundleWebPage(path, roots, { max: webBundleLimit }), data = Buffer.from(b.html);
    if (data.length <= webBundleLimit) return { data, missing: b.missing, v: versionOf(data) };
  } catch (e) { if (!(e instanceof TooBig)) throw e; }
  return buildApart(path, roots);
}

// Bundles are cached by path + mtime + size. The phone reads one like a file: the same piece channel, the same cache.
const cache = new Map<string, { key: string; made: Promise<Bundle> }>();
export async function webBundle(path: string, roots: FileRoots = {}): Promise<Bundle> {
  const st = statSync(path), key = `${st.mtimeMs}:${st.size}`;
  let hit = cache.get(path);
  if (!hit || hit.key !== key) {
    // One that is not sent is not kept either, only the answer.
    const made = build(path, roots).then(b => b.tooLarge ? { ...b, data: Buffer.alloc(0), pics: undefined } : b), mine = { key, made };
    hit = mine; cache.set(path, mine);
    made.catch(() => { if (cache.get(path) === mine) cache.delete(path); });
    while (cache.size > 8) cache.delete(cache.keys().next().value!);
  }
  return hit.made;
}
/** Picture n of version v of a page, or undefined. */
export async function webPicture(path: string, roots: FileRoots, v: string | null, n: string | null) {
  const b = await webBundle(path, roots);
  if (!b.pics || b.v !== v || !/^\d+$/.test(n ?? "")) return undefined;
  const pic = readPic(b.pics, Number(n), roots);
  if (!pic && Number(n) < b.pics.list.length) cache.delete(path); // a file behind it changed: the next opening makes a new bundle
  return pic;
}

export const web: Handler = {
  // A screenshot of the bundled page from headless Chromium on the Mac.
  async quick(t, ctx): Promise<Quick> {
    const b = await webBundle(t.path!, ctx.roots);
    const r = await remember(`shot:${t.path}:${b.v || t.v}:${ctx.width}`, async () => shoot({ html: (b.tooLarge ? await buildApart(t.path!, ctx.roots) : b).data.toString("utf8") }, ctx.width));
    return { image: r.jpg.toString("base64"), mime: "image/jpeg" };
  },
  // The bundle, read through the piece channel (as=page); it runs in the sandboxed /phi-frame.
  async full(t, ctx): Promise<Full> {
    const b = await webBundle(t.path!, ctx.roots);
    if (b.tooLarge) return { view: "error", error: tooLarge };
    return { view: "page", page: b.v, missing: b.missing.slice(0, 20), ...(b.pics ? { pics: b.pics.list.length } : {}) };
  },
};
