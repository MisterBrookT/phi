// @area ui-phone @speed pr
// brook 12-06: "iOS needs a PNG apple-touch-icon with no transparency, so serve a 180px PNG too and point apple-touch-icon at it."
import test from "node:test";
import assert from "node:assert/strict";
import { remoteIconPng } from "../../../plugins/remote/web/remote-web.ts";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";
import worker from "../../../plugins/remote/transports/cloudflare/worker/src/index.ts";

test("apple-touch-icon is a 180px opaque PNG served at /icon.png", async () => {
  assert.match(remoteAppHtml, /rel="apple-touch-icon" href="\/icon\.png"/);
  const b = Buffer.from(remoteIconPng);
  assert.equal(b.subarray(1, 4).toString(), "PNG");
  assert.equal(b.readUInt32BE(16), 180); assert.equal(b.readUInt32BE(20), 180);
  assert.equal(b[25], 2, "color type 2 = RGB, no alpha channel");
  const res = await worker.fetch(new Request("https://x.dev/icon.png"), {}, {});
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), b);
});
