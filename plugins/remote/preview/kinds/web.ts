// HTML files from the Mac run as real pages on the phone, over any network (brook 11-23: "one code path that works on
// any network"; he is on the relay most of the time). The Mac bundles the page into ONE self-contained HTML file: every
// relative asset is inlined (scripts and ES modules as data: URLs behind an importmap, CSS and its url()s, images, fonts).
// The bundle travels over the same chunked file channel as every other preview, then runs in a sandboxed frame
// (remote/web/web-frame.ts). A screenshot rendered on the Mac by headless Chromium shows at once and stays if the bundle cannot run.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep, isAbsolute } from "node:path";
import { checkRemotePath, type FileRoots } from "../../files/remote-files.ts";
import { remember, shoot, type Quick, type Full, type Handler } from "../shared.ts";

/** Bundles above this are not sent; the screenshot stays. */
export const webBundleLimit = 30 * 1024 * 1024;
const types: Record<string, string> = {
  js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png",
  jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon", avif: "image/avif", wasm: "application/wasm",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav",
  glb: "model/gltf-binary", gltf: "model/gltf+json", bin: "application/octet-stream", txt: "text/plain", csv: "text/csv",
};
const typeOf = (p: string) => types[extname(p).slice(1).toLowerCase()] ?? "application/octet-stream";
const isRelative = (u: string) => !!u && !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u.trim());

/** Build the bundle for one HTML file. Only files inside the page's folder (and allowed by checkRemotePath) are inlined. */
export function bundleWebPage(htmlPath: string, roots: FileRoots = {}) {
  const root = dirname(htmlPath);
  const missing: string[] = [];
  const read = (from: string, ref: string): { path: string; data: Buffer } | undefined => {
    let rel: string; try { rel = decodeURIComponent(ref.split(/[?#]/)[0]); } catch { return undefined; }
    const full = rel.startsWith("/") ? join(root, rel) : resolve(dirname(from), rel);
    const back = relative(root, full);
    if (!back || back.startsWith("..") || isAbsolute(back) || back.split(sep).includes("..")) { missing.push(ref); return undefined; }
    const file = checkRemotePath(full, roots);
    if (!file || file.dir) { missing.push(ref); return undefined; }
    return { path: file.path, data: readFileSync(file.path) };
  };
  const dataUrl = (type: string, data: Buffer) => `data:${type};base64,${data.toString("base64")}`;
  const asset = (from: string, ref: string) => { if (!isRelative(ref)) return ref; const f = read(from, ref); return f ? dataUrl(typeOf(f.path), f.data) : ref; };
  const css = (from: string, text: string): string => text
    .replace(/@import\s+(?:url\()?\s*(['"]?)([^'")\s]+)\1\s*\)?\s*;/g, (m, _q, ref) => { if (!isRelative(ref)) return m; const f = read(from, ref); return f ? css(f.path, f.data.toString("utf8")) : m; })
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, ref) => isRelative(ref) ? `url(${q}${asset(from, ref)}${q})` : m);

  // Modules: every relative import becomes the bare key "phi:/<path in folder>"; one importmap maps each key to a data: URL
  // (a data: module cannot resolve relative specifiers itself). The page's own importmap is folded in.
  let pageMap: { imports: Record<string, string>; scopes?: unknown } = { imports: {} };
  const html0 = readFileSync(htmlPath, "utf8");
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
    if (/\.(m?js)$/i.test(f.path)) modules.set(key, dataUrl("text/javascript", Buffer.from(rewrite(f.path, f.data.toString("utf8")))));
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
        const f = read(htmlPath, src); return f ? `<script${rest}>${f.data.toString("utf8").replace(/<\/script/gi, "<\\/script")}</script>` : m;
      }
      return isModule ? `<script${attrs}>${rewrite(htmlPath, body)}</script>` : m;
    })
    .replace(/(<(?:img|source|video|audio|input|track|embed|object|image)\b[^>]*?\s(?:src|poster|data|href|xlink:href)\s*=\s*)(["'])(.*?)\2/gi, (_m, lead, q, ref) => `${lead}${q}${asset(htmlPath, ref)}${q}`)
    .replace(/(\sstyle\s*=\s*)(["'])(.*?)\2/gi, (_m, lead, q, body) => `${lead}${q}${css(htmlPath, body)}${q}`);
  if (modules.size) {
    const map = `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(modules) }).replace(/</g, "\\u003c")}</script>`;
    html = /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, h => h + map) : map + html;
  }
  return { html, modules: modules.size, missing: [...new Set(missing)] };
}

// Bundles are cached by path + mtime + size. The phone reads one like a file: the same piece channel, the same cache.
const cache = new Map<string, { key: string; data: Buffer; missing: string[]; v: string }>();
export function webBundle(path: string, roots: FileRoots = {}) {
  const st = statSync(path), key = `${st.mtimeMs}:${st.size}`;
  let hit = cache.get(path);
  if (!hit || hit.key !== key) {
    const b = bundleWebPage(path, roots), data = Buffer.from(b.html);
    hit = { key, data, missing: b.missing, v: createHash("sha256").update(data).digest("hex").slice(0, 12) + "-" + data.length };
    cache.set(path, hit);
    while (cache.size > 8) cache.delete(cache.keys().next().value!);
  }
  return hit;
}

export const web: Handler = {
  // A screenshot of the bundled page from headless Chromium on the Mac.
  async quick(t, ctx): Promise<Quick> { const b = webBundle(t.path!, ctx.roots); const r = await remember(`shot:${t.path}:${b.v}:${ctx.width}`, () => shoot({ html: b.data.toString("utf8") }, ctx.width)); return { image: r.jpg.toString("base64"), mime: "image/jpeg" }; },
  // The bundle, read through the piece channel (as=page); it runs in the sandboxed /phi-frame.
  async full(t, ctx): Promise<Full> {
    const b = webBundle(t.path!, ctx.roots);
    if (b.data.length > webBundleLimit) return { view: "error", error: "This page and its files are too large to run on the phone" };
    return { view: "page", page: b.v, missing: b.missing.slice(0, 20) };
  },
};
