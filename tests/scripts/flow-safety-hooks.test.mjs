// @area tools @speed pr
// @passes-on-base test audit 2026-12-14: dropped the spawned smokes pr.yml already runs; added a check on that step (passes on base by design)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";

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

// The smoke itself (real session, repo extensions, faux model) runs as its own pr.yml step (tested below), so it is not run again here.
// brook 2026-12-11: "every extra extension like subagents should move to phi-brook". The base alone has no subagent tool;
// the smoke checks bash and a prompt there, and the helpers only when a package (PHI_PACKAGES) ships plugins/subagents.
test("smoke-session on the base alone skips the helper checks and says so", { timeout: 30_000 }, () => {
  const env = { ...process.env, PHI_PACKAGES: "" }; delete env.PI_SUBAGENT_CHILD;
  const r = spawnSync(process.execPath, [new URL("../../scripts/smoke-session.mjs", import.meta.url).pathname], { env, encoding: "utf8", timeout: 25_000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /skip helpers: no subagents plugin installed/);
});

// brook 11-30 (testing.md "chain smoke"): the session smoke runs in the PR gate too, not only after a merge.
test("the pr run (pr.yml) runs the session chain smoke", () => {
  const y = readFileSync(new URL("../../.github/workflows/pr.yml", import.meta.url), "utf8");
  assert.match(y, /run: node scripts\/smoke-session\.mjs/);
});

// test audit 2026-12-14: the pr.yml step is now the only full smoke run in the gate (the spawned copy here was dropped), so a
// hung smoke must fail fast there instead of eating the 5 min budget.
test("the pr.yml smoke step has its own short timeout", () => {
  const y = readFileSync(new URL("../../.github/workflows/pr.yml", import.meta.url), "utf8");
  assert.match(y, /run: node scripts\/smoke-session\.mjs\n\s+timeout-minutes: [1-3]\n/);
});
