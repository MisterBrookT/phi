// @area relay/pins @speed commit
// @passes-on-base on base the mls usage check is skipped under the nightly launchd PATH, and a skip passes; the nightly ratchet catches skips.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { deploySetTree, linkUp, realChecks, runChecks, CHECK_BUDGET_MS, budgetFor } from "../../scripts/deploy-gate.mjs";
import { gateArgs, gateBin, gateEnv, relayPlan, flipCmd } from "../../scripts/deploy-relay.mjs";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

test("phi checks cover the relay page, the phone->relay->Mac path, the proxy; a token link's 302 counts as up", () => {
  assert.ok(linkUp(200) && linkUp(302) && linkUp(401) && !linkUp(404) && !linkUp(502)); // brook 11-10: a login wall (401) is up
  const names = realChecks({ origin: "https://rc.example" }).map(c => c.name);
  assert.ok(names.includes("relay page") && names.includes("phone -> relay -> Mac"));
});

// brook 11-17 "root fix for the relay deploy": rollback is only the KV flip back to the slot that was live; never
// `wrangler rollback` (that restored an old single Worker over the router) and never a stored version file.
test("rollback is only the KV flip back to the previous live slot", () => {
  const plan = relayPlan({ relay: "/r", scripts: "/s", live: "blue", changed: ["plugins/remote/transports/cloudflare/worker/src/index.ts"] });
  assert.equal(plan.rollback, flipCmd("/r", "blue"));
  assert.match(plan.rollback, /wrangler kv key put .* live blue --remote$/);
  const src = readFileSync(new URL("../../scripts/deploy-relay.mjs", import.meta.url), "utf8");
  assert.ok(!/deployments", "list/.test(src), "never asks wrangler deployments list");
  assert.doesNotMatch(src, /wrangler rollback|relay-live-version|PHI_RELAY_LEGACY/);
});

// brook 11-10: link checks are plain HTTP in parallel (~2 s); the browser "link pinned layouts" check (flaky "Frame was
// detached") left the gate for the slow tier; each check must stay under 15 s and is timed to ~/.phi/timings.jsonl.
test("links are plain HTTP; pinned layouts are not in the gate", () => {
  const names = realChecks({ origin: "https://rc.example" }).map(c => c.name);
  assert.ok(!names.includes("link pinned layouts"));
  // brook 11-24: the artifact pins and their live checks (pin-layout-gate, live-local-links) are gone for good.
  for (const f of ["deploy-gate.mjs", "deploy-relay.mjs"]) assert.doesNotMatch(readFileSync(new URL(`../../scripts/${f}`, import.meta.url), "utf8"), /pin-layout-gate|live-local-links|pins\.json/, f);
});

test("checks run in parallel, are timed, and one over the 30 s budget fails loudly (brook 11-17)", async () => {
  assert.equal(CHECK_BUDGET_MS, 30_000);
  // brook 11-17: a dead pinned link only warns.
  const w = await runChecks([{ name: "link X", warn: true, run: async () => { throw Error("down"); } }], { budgetMs: 1000, log: () => {}, print: () => {} });
  assert.deepEqual(w.failed, []); assert.match(w.lines[0], /^warn link X: down/);
  const rows = [], t0 = Date.now();
  const r = await runChecks([
    { name: "a", run: () => new Promise(ok => setTimeout(() => ok("x"), 200)) },
    { name: "b", run: () => new Promise(ok => setTimeout(() => ok("y"), 200)) },
    { name: "slow", run: () => new Promise(ok => setTimeout(() => ok("z"), 120)) },
  ], { budgetMs: 100, log: x => rows.push(...x), print: () => {} });
  assert.ok(Date.now() - t0 < 700, "parallel (each slow check gets one retry, 2 x 200 ms)");
  assert.deepEqual(r.failed.sort(), ["a", "b", "slow"]);
  assert.match(r.lines.join("\n"), /OVER BUDGET/);
  assert.deepEqual(rows.map(x => x.name).sort(), ["gate a", "gate b", "gate slow"]);
  // brook 11-23: one slow or failed try does not fail the gate; two in a row do.
  let n = 0;
  const flaky = await runChecks([{ name: "page", run: async () => { if (n++ === 0) throw Error("timeout"); return "200"; } }], { budgetMs: 1000, log: () => {}, print: () => {} });
  assert.deepEqual(flaky.failed, []); assert.equal(n, 2);
  let m = 0;
  const down = await runChecks([{ name: "page", run: async () => { m++; throw Error("down"); } }], { budgetMs: 1000, log: () => {}, print: () => {} });
  assert.deepEqual(down.failed, ["page"]); assert.equal(m, 2);
  const ok = await runChecks([{ name: "fine", run: async () => "1" }], { budgetMs: 1000, log: () => {}, print: () => {} });
  assert.deepEqual(ok.failed, []);
});

test("the relay deploy (post-commit hook) goes through the one gate, mls gate --checks phi, with a rollback that flips KV back", () => {
  const src = readFileSync(new URL("../../scripts/deploy-relay.mjs", import.meta.url), "utf8");
  assert.deepEqual(gateArgs("D", "R"), ["gate", "--checks", "phi", "--rollback", "R", "--", "D"], "mls usage: --rollback before --");
  assert.match(src, /gateArgs\(`bash -c \$\{q\(deploy\)\}`, plan\.rollback\)/);
  assert.match(src, /relay-served\.mjs/, "post-deploy: this checkout's page must be served, else the gate rolls back");
  assert.match(readFileSync(new URL("../../plugins/remote/transports/cloudflare/index.ts", import.meta.url), "utf8"), /script: "scripts\/deploy-relay\.mjs"/, "cloudflare's deploy step is this script");
});

// mlschedule #606 renamed mk to mls; phi kept calling ~/workspace/tools/mlkit/mk and the phone page stopped deploying.
test("the gate binary is mls, found at ~/.local/bin or PHI_MLS; no old mk path", () => {
  assert.equal(gateBin({ PHI_MLS: "/x/mls" }), "/x/mls");
  assert.match(gateBin({}), /\.local\/bin\/mls$/);
  assert.ok(!readFileSync(new URL("../../scripts/deploy-relay.mjs", import.meta.url), "utf8").includes("mlkit/mk"), "no old mk path");
});
// @mac: when mls is installed, its own usage line agrees with gateArgs' order.
test("gateArgs matches the installed mls gate usage", t => {
  // The hermetic HOME hides ~/.local/bin, and the nightly's launchd PATH lacks it: look in the user's real home (userInfo
  // reads the account, not HOME), then on PATH; CI has none.
  const bin = [join(userInfo().homedir, ".local/bin"), ...(process.env.PATH ?? "").split(":")].map(d => join(d, "mls")).find(existsSync); if (!bin) return t.skip("mls not installed (CI)");
  let usage; try { usage = execFileSync(bin, ["gate", "--help"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { usage = String(e.stdout ?? "") + String(e.stderr ?? ""); }
  assert.match(usage, /--checks NAME .*--rollback CMD\] -- DEPLOY_CMD/);
});

// brook 11-09: "how to ensure this consistency so later footer changes don't destroy it": typing speed rides in the gate.
// brook 11-09 (approved via 4u 8a733518): "deploy must be within 5 min". The gate runs one deploy set, tagged
// `@deploy` (scripts/test-run.mjs; was `@speed deploy` until 12-02), in parallel, once before the upload; the slow files (layout grid, TUI jitter,
// one live state, e2e talk) never block a deploy.
test("the gate's relay page checks are the page fetch plus the tagged deploy set; no slow file rides in the gate", () => {
  const src = readFileSync(new URL("../../scripts/deploy-gate.mjs", import.meta.url), "utf8");
  const set = realChecks({ origin: "https://rc.example" }).find(c => c.name === "deploy set");
  assert.equal(set?.group, "relay page");
  // brook 12-03: the set takes 25 s quiet; a 30 s cap failed every deploy under load. Its own budget, wider than 30 s.
  assert.ok(set.budgetMs >= 120_000, "the deploy set has its own budget, not the 30 s cap");
  assert.match(src, /test-run\.mjs --deploy/);
  for (const slow of ["screen-state-grid", "tui-jitter", "one-live-state", "verify-e2e-talk", ]) assert.ok(!src.includes(slow), `${slow} not in the gate`);
});


// brook 11-17 ("not hard-code these ... find some better way"; picked "each check against its own history"):
// the limit is 2x the slow end (p90) of its last good runs, at least 5 s, at most the 30 s cap; no history = the cap.
test("each check's budget comes from its own history", () => {
  const row = (ms, ok = true) => ({ name: "gate relay page", ms, ok });
  assert.equal(budgetFor("relay page", []), 30_000, "no history: the cap");
  assert.equal(budgetFor("relay page", [row(400), row(500), row(600)]), 5_000, "fast check: 5 s floor");
  assert.equal(budgetFor("relay page", [row(4000), row(5000), row(6000), row(90000, false)]), 12_000, "2x slow end, failed runs ignored");
  assert.equal(budgetFor("relay page", [row(20000), row(20000), row(20000)]), 30_000, "never above the cap");
});

// brook 11-26 ("why didn't it auto deploy?"): a fresh slot's Mac socket arrived after 20 s; the history budget (5 s,
// learnt from 0.3 s runs) refused the deploy though the check's own wait is 60 s. A check's own budget wins.
test("a check with its own budget keeps it over the history budget", async () => {
  const slow = async () => { await new Promise(r => setTimeout(r, 60)); return "Mac online"; };
  const own = await runChecks([{ name: "slow one", budgetMs: 60_000, run: slow }], { budgetMs: 20, log: () => {}, print: () => {} });
  assert.deepEqual(own.failed, []);
  const none = await runChecks([{ name: "slow one", run: slow }], { budgetMs: 20, log: () => {}, print: () => {} });
  assert.deepEqual(none.failed, ["slow one"]);
});

// brook 12-04: "find why the relay page check takes >30 s ... make it fast". mls gate runs the deploy-set check before the
// upload and again after the flip, 30 s each; the browser set (24 s quiet) ran twice and the second run timed out under load,
// so the relay never deployed. One run per code tree: a pass for the same tree within 20 min is reused; a dirty tree never is.
test("the deploy set runs once per code tree; the post-flip check reuses the pass", async () => {
  const { deploySetReuse, deploySetPassed } = await import("../../scripts/deploy-gate.mjs");
  const kv = {}, get = k => kv[k], set = (k, v) => { kv[k] = v; };
  assert.equal(deploySetReuse("t1", { get, now: 0 }), "", "nothing yet: run it");
  deploySetPassed("t1", { set, now: 1000 });
  assert.match(deploySetReuse("t1", { get, now: 60_000 }), /reused/);
  assert.equal(deploySetReuse("t2", { get, now: 60_000 }), "", "other code: run it");
  assert.equal(deploySetReuse("t1", { get, now: 1000 + 21 * 60_000 }), "", "stale: run it");
  assert.equal(deploySetReuse("", { get, now: 2000 }), "", "uncommitted changes: never reused");
  deploySetPassed("", { set, now: 3000 }); assert.equal(kv["gate-deploy-set"].tree, "t1");
});

// brook 12-12: release 65607c62 never reached the phone. The relay deploy runs from the release folder, but the gate ran
// phi's checks from the checkout (~/workspace/tools/phi), whose node_modules lacked the release's new dependency
// (MODULE_NOT_FOUND). The gate gets PHI_DIR = the tree being deployed, so the checks use that release and its node_modules.
test("the gate runs phi's checks from the tree being deployed, never the checkout", async () => {
  assert.equal(gateEnv("/h/.phi/releases/abc+p-1/scripts/", { A: "1" }).PHI_DIR, "/h/.phi/releases/abc+p-1");
  assert.equal(gateEnv("/s/", { A: "1" }).A, "1", "keeps the rest of the environment");
  assert.match(readFileSync(new URL("../../scripts/deploy-relay.mjs", import.meta.url), "utf8"), /gateArgs\(.*env: gateEnv\(scripts\)/);
});

// brook 12-12: a release folder has no .git, so the deploy set's pre-check pass was never reused after the flip.
test("a release folder's deploy set is keyed by its release id; a git checkout by its clean tree", async () => {
  const dir = join(mkdtempSync(join(tmpdir(), "phi-rel-")), "abc+personal-1");
  mkdirSync(dir);
  assert.equal(deploySetTree(dir), "", "no RELEASE, no git: never reused");
  writeFileSync(join(dir, "RELEASE"), "abc\n");
  assert.equal(deploySetTree(dir), "release:abc+personal-1");
});
