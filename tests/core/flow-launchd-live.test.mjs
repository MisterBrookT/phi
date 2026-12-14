// @area relay/pins @speed commit
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 12-03: "launchd dev.brook.phi-proactive (the 4u daemon) runs from the checkout ~/workspace/tools/phi instead of
// ~/.phi/live, so merged fixes reach it only when someone pulls. Fix at the root ... Add a test that fails if any plist
// (except those [nightly, release]) points at the checkout."
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;
const FROM_CHECKOUT = new Set(["dev.brook.phi-nightly", "dev.brook.phi-release"]); // run from the checkout on purpose
const CHECKOUT = /workspace\/tools\/phi\//;

function plists() {
  const out = readdirSync(join(root, "scripts")).filter(f => /^dev\.brook\..*\.plist$/.test(f)).map(f => join(root, "scripts", f));
  const agents = join(homedir(), "Library/LaunchAgents");
  if (existsSync(agents)) out.push(...readdirSync(agents).filter(f => /^dev\.brook\..*\.plist$/.test(f)).map(f => join(agents, f)));
  return out;
}

test("launchd: every dev.brook.* job but nightly and release runs from ~/.phi/live, never the checkout", () => {
  const ps = plists();
  for (const p of ps) {
    const label = p.split("/").pop().replace(/\.plist$/, "");
    if (FROM_CHECKOUT.has(label)) continue;
    assert.doesNotMatch(readFileSync(p, "utf8"), CHECKOUT, `${p} points at the checkout; use ~/.phi/live`);
  }
});

test("release: a release going live restarts the live launchd services", async () => {
  const { LIVE_SERVICES } = await import("../../scripts/release.mjs");
  assert.ok(LIVE_SERVICES.includes("dev.brook.phi-proactive"));
  const src = readFileSync(join(root, "scripts/release.mjs"), "utf8");
  assert.match(src, /kickstart", "-k"/);
});
