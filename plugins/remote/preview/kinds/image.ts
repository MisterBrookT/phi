// Pictures. quick: a small JPEG from sips. full: the original bytes (pieces, cached on the phone).
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run, remember, type Handler } from "../shared.ts";

async function sipsJpeg(path: string, size: number) {
  const dir = await mkdtemp(join(tmpdir(), "phi-preview-")), out = join(dir, "q.jpg");
  try { await run("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "70", "-Z", String(size), path, "--out", out], 15_000); return await readFile(out); }
  finally { await rm(dir, { recursive: true, force: true }); }
}
export const image: Handler = {
  async quick(t, ctx) {
    const size = Math.min(640, Math.max(160, Math.round(ctx.width / 2)));
    const jpg = await remember(`img:${t.path}:${t.v}:${size}`, () => sipsJpeg(t.path!, size));
    return { image: jpg.toString("base64"), mime: "image/jpeg" };
  },
  async full() { return { view: "image", stream: true }; },
};
