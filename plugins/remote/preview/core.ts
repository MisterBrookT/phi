import { readFile } from "node:fs/promises";
// File and link preview, one place (brook 11-23 redesign): path -> kind -> handler, cache keys (version = mtime + size),
// range pieces. Shared types and helpers live in shared.ts; each kind in kinds/.
import { piece, readRange, resolveTarget, type Ctx, type Handler, type KindName } from "./shared.ts";
// The one route the phone calls: /api/sessions/:id/preview
import { media } from "./kinds/media.ts";
import { image } from "./kinds/image.ts";
import { doc } from "./kinds/doc.ts";
import { text } from "./kinds/text.ts";
import { web, webBundle, webPicture } from "./kinds/web.ts";
import { link } from "./kinds/link.ts";
import { file } from "./kinds/file.ts";
/** @public used by tests via jiti */
export const handlers: Record<KindName, Handler> = { media, image, doc, text, web, link, file };

/** The bundled HTML page (as=page; v, when given, must be its version), or picture n of version v that was left out of it (as=pic). */
async function pageBytes(path: string, as: string | null, q: URLSearchParams, ctx: Ctx): Promise<{ status: number; body: unknown }> {
  const v = q.get("v"), start = Number(q.get("start"));
  if (as === "pic") {
    const pic = await webPicture(path, ctx.roots, v, q.get("n"));
    return pic ? { status: 200, body: { v, mime: pic.mime, ...piece(pic.data.length, start, (s, n) => pic.data.subarray(s, s + n)) } } : { status: 404, body: { error: "no such picture in this version" } };
  }
  const b = await webBundle(path, ctx.roots);
  if (b.tooLarge) return { status: 413, body: { error: "This page is too large to show here" } };
  if (v && v !== b.v) return { status: 409, body: { error: "This page changed on the Mac" } };
  return { status: 200, body: { v: b.v, ...piece(b.data.length, start, (s, n) => b.data.subarray(s, s + n)) } };
}

/** A part pdf.js asks for while it draws a PDF (its tables, fonts and decoders): not in the page's scripts, most PDFs need none. */
const pdfParts: Record<string, string> = { cMapUrl: "cmaps", standardFontDataUrl: "standard_fonts", wasmUrl: "wasm" };
async function pdfPart(kind: string | null, name: string | null): Promise<{ status: number; body: unknown }> {
  const dir = Object.hasOwn(pdfParts, kind ?? "") && pdfParts[kind!];
  const data = dir && /^[\w-]+\.(bcmap|pfb|ttf|wasm)$/.test(name ?? "") && await readFile(new URL(`../web/assets/vendor/pdfjs/${dir}/${name}`, import.meta.url)).catch(() => undefined);
  return data ? { status: 200, body: { data: data.toString("base64") } } : { status: 404, body: { error: "no such part" } };
}

/** what=info|quick|full|bytes|pdfpart. bytes: one piece from start (as=page, as=pic: pageBytes). */
export async function servePreview(q: URLSearchParams, ctx: Ctx): Promise<{ status: number; body: unknown }> {
  if (q.get("what") === "pdfpart") return pdfPart(q.get("kind"), q.get("name"));
  const t = resolveTarget({ path: q.get("path"), url: q.get("url") }, ctx.roots);
  if (!t) return { status: 404, body: { error: "file unavailable" } };
  const info = { kind: t.kind, fileKind: t.fileKind, name: t.name, size: t.size, mime: t.mime, v: t.v, path: t.path, url: t.url };
  const what = q.get("what") ?? "info";
  try {
    if (what === "info") return { status: 200, body: info };
    if (what === "bytes") {
      if (!t.path) return { status: 400, body: { error: "no bytes for a link" } };
      const as = q.get("as"); if (as === "page" || as === "pic") return await pageBytes(t.path, as, q, ctx);
      const body = piece(t.size, Number(q.get("start")), (s, n) => readRange(t.path!, s, n));
      // The version these bytes surely have: a save may have come between looking and reading.
      return { status: 200, body: { v: resolveTarget({ path: t.path!, url: null }, ctx.roots)?.v ?? "", ...body } };
    }
    const h = handlers[t.kind];
    if (what === "quick") return { status: 200, body: { ...info, ...(await h.quick(t, ctx)) } };
    if (what === "full") return { status: 200, body: { ...info, ...(await h.full(t, ctx)) } };
    return { status: 400, body: { error: "what=info|quick|full|bytes" } };
  } catch (error) { return { status: 415, body: { ...info, error: error instanceof Error ? error.message : "no preview" } }; }
}
