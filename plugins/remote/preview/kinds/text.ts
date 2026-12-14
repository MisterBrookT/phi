// Markdown, code, JSON, CSV, plain text. quick: the first lines. full: Markdown as HTML, CSV as a table, the rest as text.
import { readFile } from "node:fs/promises";
import { readRange, type Handler } from "../shared.ts";

const fullLimit = 1_000_000;
export const text: Handler = {
  async quick(t) { return { text: readRange(t.path!, 0, Math.min(t.size, 4000)).toString("utf8").replace(/\uFFFD+$/, "") }; },
  async full(t, ctx) {
    if (t.size > fullLimit) return { view: "file", note: "Too long to show on the phone" };
    const body = await readFile(t.path!, "utf8");
    if (t.fileKind === "markdown") return { view: "html", html: ctx.markdown ? ctx.markdown(body, t.path!.replace(/\/[^/]*$/, "")) : body, edit: true };
    if (/\.csv$/i.test(t.path!)) return { view: "table", text: body };
    return { view: "code", text: body, edit: t.fileKind === "text" };
  },
};
