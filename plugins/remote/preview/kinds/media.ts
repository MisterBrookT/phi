// Video and audio. quick: a poster frame from ffmpeg. full: the phone plays the file in its own <video>/<audio>; the
// service worker answers Safari's Range requests from 1 MB pieces (core.ts bytes), so it starts at once and seeks.
import { runTool, remember, type Handler } from "../shared.ts";

export const media: Handler = {
  async quick(t, ctx) {
    if (t.fileKind !== "video") return { text: "Audio" };
    const w = Math.min(960, ctx.width);
    const jpg = await remember(`poster:${t.path}:${t.v}:${w}`, async () => {
      for (const at of ["1", "0"]) {
        const out = await runTool("ffmpeg", ["-v", "error", "-ss", at, "-i", t.path!, "-frames:v", "1", "-vf", `scale='min(${w},iw)':-2`, "-f", "image2", "-c:v", "mjpeg", "-q:v", "5", "pipe:1"], 20_000).catch(() => Buffer.alloc(0));
        if (out.length) return out;
      }
      throw Error("no poster frame");
    });
    return { image: jpg.toString("base64"), mime: "image/jpeg" };
  },
  async full(t) { return { view: t.fileKind === "video" ? "video" : "audio", stream: true }; },
};
