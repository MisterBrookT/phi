// Anything else: a Quick Look thumbnail when macOS has one, and the original.
import { qlThumb } from "./doc.ts";
import { remember, type Handler } from "../shared.ts";

export const file: Handler = {
  async quick(t, ctx) { const png = await remember(`ql:${t.path}:${t.v}:${ctx.width}`, () => qlThumb(t.path!, Math.min(800, ctx.width))); return { image: png.toString("base64"), mime: "image/png" }; },
  async full() { return { view: "file" }; },
};
