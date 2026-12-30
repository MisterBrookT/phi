// A program: makes the bundle of a big HTML page in a process of its own, so the hub neither stands still nor holds the page's
// 100 MB (web.ts starts it). Arguments: the file, its allowed roots as JSON. Output: one line of JSON, then the bundle.
import { statSync } from "node:fs";
import { createHash } from "node:crypto";
import { bundleWebPage, webBundleLimit, type BuiltPage } from "./web.ts";
import { PicTaker } from "./web-pics.ts";
import type { FileRoots } from "../../files/remote-files.ts";

function build(path: string, roots: FileRoots): BuiltPage & { data: Buffer } {
  // The caller only guessed the size: at or below the limit the page stays as it is.
  if (statSync(path).size <= 2 * webBundleLimit) {
    const b = bundleWebPage(path, roots), data = Buffer.from(b.html);
    if (data.length <= webBundleLimit) return { data, missing: b.missing };
  }
  const taker = new PicTaker(), b = bundleWebPage(path, roots, { taker }), data = Buffer.from(b.html);
  return { data, missing: b.missing, pics: taker.pics, v: taker.hash.update(createHash("sha256").update(data).digest()).digest("hex").slice(0, 12) + "-" + data.length };
}

const { data, ...head } = build(process.argv[2], JSON.parse(process.argv[3]) as FileRoots);
process.stdout.write(JSON.stringify(head) + "\n");
process.stdout.write(data);
