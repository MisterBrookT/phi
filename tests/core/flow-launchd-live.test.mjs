// @area relay/pins @speed commit
// @passes-on-base over-tests 2026-12-25: cases removed only; the ones left are unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 12-03: "launchd dev.brook.phi-proactive (the 4u daemon) runs from the checkout ~/workspace/tools/phi instead of
// ~/.phi/live, so merged fixes reach it only when someone pulls. Fix at the root ... Add a test that fails if any plist
// (except those [nightly, release]) points at the checkout."
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;
const FROM_CHECKOUT = new Set(["dev.brook.phi-nightly", "dev.brook.phi-release"]); // run from the checkout on purpose
const CHECKOUT = /workspace\/tools\/phi\//;

function plists() {
  return readdirSync(join(root, "scripts")).filter(f => /^dev\.brook\..*\.plist$/.test(f)).map(f => join(root, "scripts", f));
}

test("launchd: every plist phi ships but nightly and release runs from ~/.phi/live, never the checkout", () => {
  const ps = plists();
  for (const p of ps) {
    const label = p.split("/").pop().replace(/\.plist$/, "");
    if (FROM_CHECKOUT.has(label)) continue;
    assert.doesNotMatch(readFileSync(p, "utf8"), CHECKOUT, `${p} points at the checkout; use ~/.phi/live`);
  }
});
