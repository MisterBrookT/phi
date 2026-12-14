// @area relay/pins @speed commit
// @passes-on-base brook 12-09 prepare for public: the example host replaces brook's real one; same behaviour checked
import { dirname, join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The post-commit hook must deploy whenever anything the relay Worker bundles changes.
test("the cloudflare deploy watches every file the relay bundles", async () => {
  const { RELAY_INPUTS: pattern } = await import("../../../../../../plugins/remote/transports/cloudflare/index.ts");
  const W = "plugins/remote/transports/cloudflare/worker/";
  // Walk every file the slot Worker bundles (its relative imports, transitively): each must trigger a deploy.
  const seen = new Set(), todo = [W + "src/index.ts", W + "router/index.ts"];
  while (todo.length) {
    const file = todo.pop(); if (seen.has(file)) continue; seen.add(file);
    for (const dep of readFileSync(new URL("../../../../../../" + file, import.meta.url), "utf8").matchAll(/from "(\.\.?\/[^"]+)"/g)) todo.push(join(dirname(file), dep[1]));
  }
  assert.ok(seen.size >= 5);
  for (const file of [...seen, W + "slot/wrangler.blue.jsonc", W + "router/wrangler.jsonc"]) assert.match(file, pattern, `${file} change deploys the relay`);
  assert.doesNotMatch("plugins/remote/hub/remote-hub.ts", pattern, "Mac-only files do not deploy");
  const pkg = JSON.parse(readFileSync(new URL("../../../../../../package.json", import.meta.url), "utf8"));
  assert.match(pkg.scripts.prepare, /core\.hooksPath scripts\/git-hooks/);
});

test("the relay page lets the phone show pictures it fetched from the Mac (blob: images in chat bubbles)", () => {
  const src = readFileSync(new URL("../../../../../../plugins/remote/transports/cloudflare/worker/src/index.ts", import.meta.url), "utf8");
  const csp = src.match(/"content-security-policy": `([^`]+)`/)[1];
  assert.match(csp, /img-src [^;]*\bblob:/, "chat images are blob: URLs; without this the relay shows grey boxes");
});

test("the relay page lets pi-rc tabs frame https pages (no frame-src fell back to default-src 'none': every tab blank on the relay)", () => {
  const src = readFileSync(new URL("../../../../../../plugins/remote/transports/cloudflare/worker/src/index.ts", import.meta.url), "utf8");
  const csp = src.match(/"content-security-policy": `([^`]+)`/)[1];
  assert.match(csp, /frame-src https:(;|$)/, "https pages only; http stays blocked (mixed content), the page shows Open normally");
  assert.match(csp, /frame-ancestors 'none'/, "nobody may frame the relay page itself");
  assert.match(csp, /default-src 'none'/);
});

// 4u 11-10: a worker's commit on a worktree branch (update-plan) ran this hook and put branch code live.
test("post-commit relay deploy runs only on main, never from a worktree branch", () => {
  const src = readFileSync(new URL("../../../../../../scripts/deploy-commit.mjs", import.meta.url), "utf8");
  const guard = src.indexOf('!== "main") process.exit(0)'), deploy = src.indexOf("spawnSync(process.execPath");
  assert.ok(guard > 0 && guard < deploy, "the main-branch guard comes before the deploy");
});
