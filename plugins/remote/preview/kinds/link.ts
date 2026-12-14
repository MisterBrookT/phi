// http(s) links (brook 11-23, 12-04). quick: a screenshot from headless Chromium on the Mac, with the page title. full
// (kinds/reader.ts): a paper's PDF as pages in the PDF viewer; the live page in a frame when the site allows framing; else a
// reader view the Mac extracted (Readability); Safari only when nothing else works. original: a new tab.
import { remember, shoot, type Handler } from "../shared.ts";
import { pdfPages } from "./doc.ts";
import { readLink } from "./reader.ts";

export const link: Handler = {
  async quick(t, ctx) {
    const r = await remember(`link:${t.url}:${ctx.width}:${Math.floor(Date.now() / 600_000)}`, () => shoot({ url: t.url }, ctx.width));
    return { image: r.jpg.toString("base64"), mime: "image/jpeg", title: r.title };
  },
  async full(t, ctx) {
    const v = await remember(`read:${t.url}:${Math.floor(Date.now() / 600_000)}`, () => readLink(t.url!));
    if (v.view !== "pdf") return v;
    const r: any = await pdfPages(v.file, false, ctx.page ? String(ctx.page) : null, undefined, String(ctx.width), v.pdfUrl);
    if (r.status !== 200) return { view: "safari", url: t.url, reason: r.error };
    return ctx.page ? { view: "page", page: r.page, pages: r.pages, image: r.data, mime: r.mimeType } : { view: "pages", pages: r.pages, label: "Page", pdfUrl: v.pdfUrl };
  },
};
