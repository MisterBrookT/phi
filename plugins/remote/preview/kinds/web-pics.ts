// Pictures taken out of a big HTML page (brook 2026-12-30: a 107 MB page, its pictures data: strings in a script, must open on
// the iPad). Each large base64 picture becomes a tiny SVG of the same size with a number, `…#phi=N`: valid, so the page sees no
// error, and its place has the right shape. The frame (web/web-frame.ts) asks for picture N when it comes near the view.
// Nothing is copied: a picture is remembered as a place in the file it came from, and read from there when asked for.
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { checkRemotePath, type FileRoots } from "../../files/remote-files.ts";
import { readRange } from "../shared.ts";

/** Where picture N is: raw bytes of an image file, or base64 text inside an HTML or JS file. */
interface Pic { file: string; start: number; length: number; raw: boolean; mime: string }
export interface PicList { list: Pic[]; stamps: Record<string, string> }

/** base64 characters; a shorter picture stays in the page (it costs less than a request). */
const large = 4096;
const stamp = (path: string) => { const st = statSync(path); return `${st.mtimeMs}:${st.size}`; };
const pictureTypes = /^image\/(png|jpeg|jpg|gif|webp|avif|bmp|svg\+xml)$/i;

/** Width and height from the first bytes; undefined for the types not read here. */
function pictureSize(b: Buffer): [number, number] | undefined {
  if (b.length < 32) return undefined;
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.toString("latin1", 0, 3) === "GIF") return [b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.readUInt16BE(0) === 0xffd8) return jpegSize(b);
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return webpSize(b);
  return undefined;
}
function jpegSize(b: Buffer): [number, number] | undefined {
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += m === 0xff ? 1 : 2 + b.readUInt16BE(i + 2);
  }
  return undefined;
}
function webpSize(b: Buffer): [number, number] | undefined {
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8X") return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (kind === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === "VP8L") { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1]; }
  return undefined;
}

/** Collects pictures while a bundle is made. Texts are latin1 here, so a place in the text is a place in the file. */
export class PicTaker {
  readonly pics: PicList = { list: [], stamps: {} };
  readonly hash = createHash("sha256");
  private readonly byHash = new Map<string, string>();

  /** The stand-in for one picture; equal pictures share a number. */
  private take(data: Buffer, pic: Pic): string {
    const id = createHash("sha256").update(pic.mime).update(data).digest("hex"), known = this.byHash.get(id);
    if (known) return known;
    const [w, h] = pictureSize(data) ?? [800, 600];
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"/>`).toString("base64");
    const url = `data:image/svg+xml;base64,${svg}#phi=${this.pics.list.length}`;
    this.pics.list.push(pic); this.hash.update(id); this.byHash.set(id, url); this.pics.stamps[pic.file] ??= stamp(pic.file);
    return url;
  }
  /** An image file named by an <img>; undefined: leave it in the page. */
  file(path: string, mime: string, data: Buffer): string | undefined {
    return data.length * 4 / 3 >= large && pictureTypes.test(mime) ? this.take(data, { file: path, start: 0, length: data.length, raw: true, mime }) : undefined;
  }
  private swap(path: string, text: string, at: number, m: string, mime: string, base64: string): string {
    // JSON may write "/" as "\/"; any other backslash is not base64: left alone. A CSS url() is not an <img>: it stays.
    const plain = base64.replace(/\\\//g, "/");
    if (plain.includes("\\") || !pictureTypes.test(mime) || /url\(\s*\\?["']?$/i.test(text.slice(Math.max(0, at - 12), at))) return m;
    return this.take(Buffer.from(plain, "base64"), { file: path, start: at + m.length - base64.length, length: base64.length, raw: false, mime: mime.toLowerCase() });
  }
  private inScript(path: string, text: string, from: number, to: number): string {
    return text.slice(from, to).replace(/data:(image\\?\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/\\]{4096,}={0,2})/gi, (m, mime: string, b: string, at: number) => this.swap(path, text, from + at, m, mime.replace("\\", ""), b));
  }
  private inTags(path: string, text: string, from: number, to: number): string {
    return text.slice(from, to).replace(/(<img\b[^>]*?\ssrc\s*=\s*["']?)data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]{4096,}={0,2})/gi, (m, lead: string, mime: string, b: string, at: number) =>
      lead + this.swap(path, text, from + at + lead.length, m.slice(lead.length), mime, b));
  }
  /** A JS file's bytes as text, its large pictures swapped. */
  script(path: string, data: Buffer): string { const t = data.toString("latin1"); return Buffer.from(this.inScript(path, t, 0, t.length), "latin1").toString("utf8"); }
  /** An HTML file's bytes as text, the large pictures of its <img> tags and scripts swapped. */
  html(path: string, data: Buffer): string {
    const t = data.toString("latin1"), out: string[] = []; let at = 0;
    for (const m of t.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)) { out.push(this.inTags(path, t, at, m.index), this.inScript(path, t, m.index, m.index + m[0].length)); at = m.index + m[0].length; }
    out.push(this.inTags(path, t, at, t.length));
    return Buffer.from(out.join(""), "latin1").toString("utf8");
  }
}

/** Picture n of a bundle. undefined: no such number, or its file changed or is no longer allowed since the bundle was made. */
export function readPic(pics: PicList, n: number, roots: FileRoots): { mime: string; data: Buffer } | undefined {
  const p = Number.isInteger(n) ? pics.list[n] : undefined, file = p && checkRemotePath(p.file, roots);
  if (!p || file?.path !== p.file || stamp(p.file) !== pics.stamps[p.file]) return undefined;
  const data = readRange(p.file, p.start, p.length);
  return { mime: p.mime, data: p.raw ? data : Buffer.from(data.toString("latin1").replaceAll("\\", ""), "base64") };
}
