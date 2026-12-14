// File and link preview, one place (brook 11-23 redesign): path -> kind -> handler, cache keys (version = mtime + size),
// range pieces. Shared types and helpers live in shared.ts; each kind in kinds/.
import { piece, readRange, resolveTarget, type Ctx, type Handler, type KindName } from "./shared.ts";
// The one route the phone calls: /api/sessions/:id/preview
import { media } from "./kinds/media.ts";
import { image } from "./kinds/image.ts";
import { doc } from "./kinds/doc.ts";
import { text } from "./kinds/text.ts";
import { web, webBundle } from "./kinds/web.ts";
import { link } from "./kinds/link.ts";
import { file } from "./kinds/file.ts";
/** @public used by tests via jiti */
export const handlers: Record<KindName, Handler> = { media, image, doc, text, web, link, file };

/** what=info|quick|full|bytes. bytes: one piece from start (as=page: the bundled HTML page instead of the file). */
export async function servePreview(q: URLSearchParams, ctx: Ctx): Promise<{ status: number; body: unknown }> {
  const t = resolveTarget({ path: q.get("path"), url: q.get("url") }, ctx.roots);
  if (!t) return { status: 404, body: { error: "file unavailable" } };
  const info = { kind: t.kind, fileKind: t.fileKind, name: t.name, size: t.size, mime: t.mime, v: t.v, path: t.path, url: t.url };
  const what = q.get("what") ?? "info";
  try {
    if (what === "info") return { status: 200, body: info };
    if (what === "bytes") {
      if (!t.path) return { status: 400, body: { error: "no bytes for a link" } };
      if (q.get("as") === "page") { const b = webBundle(t.path, ctx.roots); return { status: 200, body: { v: b.v, ...piece(b.data.length, Number(q.get("start")), (s, n) => b.data.subarray(s, s + n)) } }; }
      return { status: 200, body: { v: t.v, ...piece(t.size, Number(q.get("start")), (s, n) => readRange(t.path!, s, n)) } };
    }
    const h = handlers[t.kind];
    if (what === "quick") return { status: 200, body: { ...info, ...(await h.quick(t, ctx)) } };
    if (what === "full") return { status: 200, body: { ...info, ...(await h.full(t, ctx)) } };
    return { status: 400, body: { error: "what=info|quick|full|bytes" } };
  } catch (error) { return { status: 415, body: { ...info, error: error instanceof Error ? error.message : "no preview" } }; }
}
