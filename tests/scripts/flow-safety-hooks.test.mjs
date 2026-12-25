// @area tools @speed pr
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const hook = n => new URL(`../../scripts/git-hooks/${n}`, import.meta.url);

// brook 2026-12-04 (3 moments): the commit hook = `npm run check` (lint + touched commit tests + base check); no
// pre-push hook (GitHub's ruleset protects main).
test("pre-commit runs the check, refuses on failure, names the bypass", () => {
  const s = readFileSync(hook("pre-commit"), "utf8");
  assert.ok(statSync(hook("pre-commit")).mode & 0o111, "executable");
  assert.match(s, /test-run\.mjs --check/);
  assert.match(s, /exit 1/);
  assert.match(s, /PHI_SKIP_PRECOMMIT=1/);
});

// brook 11-10: the session smoke runs after deploy-relay and post-merge, reports, never reverts by itself.
test("smoke-session runs after merges, with a revert command but no auto-revert (a relay deploy only flips blue/green, so it has no smoke step)", () => {
  const pm = readFileSync(hook("post-merge"), "utf8");
  assert.ok(statSync(hook("post-merge")).mode & 0o111);
  assert.match(pm, /smoke-session\.mjs/); assert.match(pm, /exit 0\s*$/);
  const smoke = readFileSync(new URL("../../scripts/smoke-session.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(smoke, /spawn|execSync|reset --hard ORIG_HEAD"\)/, "prints the revert, does not run it");
});
