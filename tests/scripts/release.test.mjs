// @area relay/pins @speed commit
// @passes-on-base no-pin (2026-12-24): only the cases of the removed phi.base pin went; the new pairing rule is in flow-release-pairing
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base path update: the relay-input path plugins/installed-web.ts moved to plugins/core/installed.ts
// brook 11-24 ("my iphone and ipad cannot connect ... two slots, one stable one, one new one, ensure the new one is
// fine, then replace"): the Mac side runs a checked release (~/.phi/live -> ~/.phi/releases/<sha>), never the working
// checkout. A half-moved file in the checkout broke the hub and every session that day.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readlinkSync, writeFileSync, symlinkSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, flip, shouldSkip, fetchFailStep, FETCH_ALERT_AT, sameLock } from "../../scripts/release.mjs";
import { codeVersion, phiCodeVersion } from "../../plugins/remote/session/remote-autoreload.ts";

test("flip moves the live link to the new release in one rename, and back for rollback", () => {
	const d = mkdtempSync(join(tmpdir(), "rel-")), a = join(d, "releases/a"), b = join(d, "releases/b"), live = join(d, "live");
	mkdirSync(a, { recursive: true }); mkdirSync(b, { recursive: true });
	flip(live, a); assert.equal(readlinkSync(live), a);
	flip(live, b); assert.equal(readlinkSync(live), b);
	flip(live, a); assert.equal(readlinkSync(live), a, "rollback");
});

test("code run from a release follows the live link only; edits to its files change nothing", () => {
	const d = mkdtempSync(join(tmpdir(), "rel-")), a = join(d, "releases/aaa"), b = join(d, "releases/bbb"), live = join(d, "live");
	mkdirSync(join(a, "plugins"), { recursive: true }); mkdirSync(b, { recursive: true });
	symlinkSync(a, live);
	const before = codeVersion(a, live);
	writeFileSync(join(a, "plugins/x.ts"), "edited");
	assert.equal(codeVersion(a, live), before, "a file edit is not a new version");
	flip(live, b);
	assert.notEqual(codeVersion(a, live), before, "a flip is");
});

test("code run from a working checkout still watches its files (tests, dev)", () => {
	const d = mkdtempSync(join(tmpdir(), "co-")); mkdirSync(join(d, "plugins"));
	assert.equal(codeVersion(d), phiCodeVersion(d));
});

// brook 11-25 ("whenever code changes, phi updates"): launchd dev.brook.phi-release runs `release.mjs --follow` every 2 min on origin/main.
test("follow releases a new commit, skips the live one, and checks a red commit once, not every 2 min", () => {
	assert.equal(shouldSkip({ sha: "b", live: "a", failed: "", follow: true }), "");
	assert.ok(shouldSkip({ sha: "a", live: "a", failed: "", follow: true }));
	assert.ok(shouldSkip({ sha: "b", live: "a", failed: "b", follow: true }), "a red commit is not rechecked");
	assert.equal(shouldSkip({ sha: "b", live: "a", failed: "b", follow: false }), "", "by hand you can always retry");
});

// brook 11-26 ("why didn't it auto deploy?"): merges happen on GitHub, so the post-commit hook never saw PR #27 and its
// phone page never went live. release --follow deploys the relay from the live release when the page inputs changed
// since the last deployed sha (kv relay-deployed); a failed deploy is tried once per sha. brook 11-26: the served
// /version hash is of the bundled page, so comparing it with a source hash redeployed every 2 min; compare shas.
test("relay follow: deploys when the page changed since the deployed sha, once per failed sha", async () => {
	const { deploySkip } = await import("../../scripts/release.mjs");
	const { RELAY_INPUTS } = await import("../../plugins/remote/transports/cloudflare/index.ts");
	assert.equal(deploySkip({ sha: "s2", deployed: "s1", failed: "" }), "", "page changed: deploy");
	assert.match(deploySkip({ sha: "s1", deployed: "s1", failed: "" }), /already/);
	assert.match(deploySkip({ sha: "s2", deployed: "s1", failed: "s2" }), /failed/, "an old plain-string row counts as given up");
	assert.equal(deploySkip({ sha: "s3", deployed: "s1", failed: "s2" }), "", "a new sha retries");
	assert.ok(RELAY_INPUTS.test("plugins/remote/web/core/js/02-stream.ts") && RELAY_INPUTS.test("plugins/remote/transports/cloudflare/worker/src/index.ts"));
	// brook 2026-12-09: a plugin's phone pieces (plugins/<name>/web/) and the install list feed the page too.
	assert.ok(RELAY_INPUTS.test("plugins/foryou/web/js/16-foryou-click.ts") && RELAY_INPUTS.test("plugins/remote/web/installed-web.ts"));
	assert.ok(!RELAY_INPUTS.test("scripts/release.mjs") && !RELAY_INPUTS.test("plugins/some-plugin/logic.ts"));
});

// tools 2026-12-26: #346 changed one README under plugins/remote/api and deployed the page (54 s, in which no release
// starts). Rule: the built bundle decides, never a list of files; when either side is unknown, it deploys.
test("relay follow: the same bundle is not deployed, a new or unknown one is", async () => {
	const { followDeploy } = await import("../../scripts/release.mjs");
	const go = async (was, now) => {
		const kv = { "relay-deployed": "s1", "relay-bundle": was }; let runs = 0;
		await followDeploy({ name: "relay", script: "x.mjs", kv: "relay" }, "s2", "/nowhere", "", { kvGet: (k, d) => kv[k] ?? d, kvSet: (k, v) => { kv[k] = v; }, bundle: async () => now, run: () => { runs++; return { status: 0 }; } });
		assert.equal(kv["relay-deployed"], "s2"); return runs;
	};
	assert.equal(await go("a", "a"), 0); assert.equal(await go("a", "b"), 1);
	assert.equal(await go("", "a"), 1, "no known live bundle"); assert.equal(await go("", ""), 1, "both unknown"); assert.equal(await go("a", ""), 1, "could not build");
});

// brook 2027-01-02 (phi and its add-on fully apart): the phone page holds the add-ons' pieces, but was only compared on a phi
// release, so an add-on's new page, or its rollback, reached the phone with phi's next release. Rule: an add-on going live
// or back is compared within one tick: deployed when the page differs, noted when not, and then quiet until the next change.
test("relay follow: an add-on going live or back deploys its page without a phi release", async t => {
	const { followDeploy, withAddons } = await import("../../scripts/release.mjs");
	const { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } = await import("node:fs"), { join } = await import("node:path"), { tmpdir } = await import("node:os");
	const home = mkdtempSync(join(tmpdir(), "phi-addon-")), live = join(home, "live"); t.after(() => rmSync(home, { recursive: true, force: true }));
	for (const r of ["aaaaaaaa1111", "bbbbbbbb2222", "cccccccc3333"]) { mkdirSync(join(home, r)); writeFileSync(join(home, r, "package.json"), '{"name":"@x/addon"}'); }
	const page = { aaaaaaaa1111: "A", bbbbbbbb2222: "B", cccccccc3333: "B" }, kv = { "relay-deployed": "s1", "relay-bundle": "A" }, runs = []; let built = 0, now = "";
	const tick = async (release, status = 0) => {
		rmSync(live, { force: true }); symlinkSync(join(home, now = release), live);
		await followDeploy({ name: "relay", script: "x.mjs", kv: "relay" }, withAddons("s1", [live]), "/nowhere", "", { kvGet: (k, d) => kv[k] ?? d, kvSet: (k, v) => { kv[k] = v; },
			bundle: async () => { built++; return page[now]; }, run: () => { runs.push(now); if (!status) kv["relay-bundle"] = page[now]; return { status }; } });
	};
	await tick("aaaaaaaa1111"); assert.equal(kv["relay-deployed"], "s1+addon-aaaaaaaa"); assert.deepEqual(runs, [], "same page");
	await tick("aaaaaaaa1111"); assert.equal(built, 1, "nothing new: not built again");
	await tick("bbbbbbbb2222"); assert.deepEqual(runs, ["bbbbbbbb2222"]);
	await tick("cccccccc3333"); assert.equal(runs.length, 1, "other code, same page");
	await tick("aaaaaaaa1111"); assert.deepEqual(runs, ["bbbbbbbb2222", "aaaaaaaa1111"], "back");
	await tick("bbbbbbbb2222", 1); await tick("bbbbbbbb2222", 1); assert.equal(runs.length, 3, "a failed deploy waits before its next try");
	assert.equal(withAddons("s1", []), "s1", "no add-on");
});

test("bundleId: follows every built file of the slot and the router, not maps, READMEs or the folder; a failed build is unknown", async () => {
	const { bundleId } = await import("../../scripts/deploy-relay.mjs");
	const { mkdirSync, writeFileSync } = await import("node:fs"), { join } = await import("node:path");
	const id = (files = {}, router = "r") => bundleId({ log: () => {}, build: (config, out) => {
		mkdirSync(out); for (const [f, v] of Object.entries(config.startsWith("router/") ? { "index.js": router } : { "index.js": "page", ...files })) writeFileSync(join(out, f), v);
	} });
	const base = await id();
	assert.match(base, /^[0-9a-f]{16}$/);
	assert.equal(await id({ "index.js.map": "x", "README.md": "x" }), base);
	assert.notEqual(await id({ "index.js": "page2" }), base); assert.notEqual(await id({ "a.css": "x" }), base); assert.notEqual(await id({}, "r2"), base);
	assert.equal(await bundleId({ log: () => {}, build: () => { throw Error("no wrangler"); } }), "");
});

test("relay page build id is one shared function, same as the Worker's", async () => {
	const { pageBuildId } = await import("../../plugins/remote/transports/cloudflare/worker/src/build-id.ts");
	assert.equal(pageBuildId("x"), pageBuildId("x"));
	assert.notEqual(pageBuildId("x"), pageBuildId("y"));
});

// brook 12-02: git fetch failed 860 times in a row (dead proxy) with only stack traces in the log. N failures in a row put
// ONE 4u item; later failures stay quiet; a good fetch resets the count.
test("release --follow: a failing fetch alerts once after FETCH_ALERT_AT in a row, then resets on success", () => {
	let n = 0, alerts = 0;
	for (let i = 0; i < 20; i++) { const s = fetchFailStep(n, false); n = s.count; if (s.alert) alerts++; }
	assert.equal(n, 20); assert.equal(alerts, 1);
	assert.deepEqual(fetchFailStep(n, true), { count: 0, alert: false });
	assert.equal(fetchFailStep(FETCH_ALERT_AT - 1, false).alert, true);
});

// brook 12-04: "a blocked relay deploy must not fail silently: retry with backoff (on the next --follow ticks, max 3), then
// put a 4u item". The gate timed out twice (deploy set waited behind a 35 min ratchet) and the phone page stayed two merges old.
test("a failed relay deploy retries with backoff, 3 tries per sha, then one 4u item", async () => {
	const { deploySkip, deployFailStep, DEPLOY_TRIES } = await import("../../scripts/release.mjs");
	assert.equal(DEPLOY_TRIES, 3);
	let row = null, alerts = 0, t = 0;
	const at = { sha: "s2", deployed: "s1" };
	for (let i = 1; i <= 3; i++) {
		assert.equal(deploySkip({ ...at, failed: row, now: t }), "", `try ${i} runs`);
		const s = deployFailStep(row, "s2", t); row = s.row; if (s.alert) alerts++;
		assert.equal(row.tries, i);
		assert.match(deploySkip({ ...at, failed: row, now: t + 1000 }), i < 3 ? /waiting to retry/ : /waiting for a new commit/, "not on the very next tick");
		t = row.next;
	}
	assert.equal(alerts, 1, "one 4u item, on the last try");
	assert.match(deploySkip({ ...at, failed: row, now: t + 1e9 }), /new commit/, "then it stops");
	assert.equal(deploySkip({ ...at, sha: "s3", failed: row, now: t }), "", "a new sha starts over");
	assert.equal(deployFailStep(row, "s3", 0).row.tries, 1);
	const gaps = [1, 2].map(n => deployFailStep({ sha: "x", tries: n - 1, next: 0 }, "x", 0).row.next);
	assert.ok(gaps[1] > gaps[0], "backoff grows");
});

// brook 12-03: #97 added katex; the release cloned the checkout's node_modules (installed before katex) and its check
// failed on "Cannot find package 'katex'". A release clones node_modules only when it was installed from the same
// lockfile; otherwise it runs npm ci for its own lockfile.
test("a release reuses the checkout's node_modules only when it matches the release lockfile", () => {
  const d = mkdtempSync(join(tmpdir(), "rel-lock-"));
  const lock = (pk) => JSON.stringify({ packages: { "": { name: "x" }, ...pk } });
  writeFileSync(join(d, "installed.json"), lock({ "node_modules/a": { version: "1.0.0" } }));
  writeFileSync(join(d, "same.json"), lock({ "node_modules/a": { version: "1.0.0" } }));
  writeFileSync(join(d, "added.json"), lock({ "node_modules/a": { version: "1.0.0" }, "node_modules/katex": { version: "0.16.0" } }));
  assert.equal(sameLock(join(d, "installed.json"), join(d, "same.json")), true);
  assert.equal(sameLock(join(d, "installed.json"), join(d, "added.json")), false, "a new dependency needs npm ci");
  assert.equal(sameLock(join(d, "missing.json"), join(d, "same.json")), false, "no install record: npm ci");
});

// brook 2026-12-09 (Goal 2: "skip `npm ci` when package-lock.json is unchanged since the live release (reuse the previous
// release's node_modules via ... APFS clone copy, `cp -c`)"; target merge -> live under 40 s). The checkout's node_modules
// is often on another branch's lockfile, so the live release's tree is tried too; npm ci only when neither matches.
test("a release clones the live release's node_modules when its lockfile is unchanged; npm ci only when none match", async () => {
  const { execFileSync } = await import("node:child_process");
  const { existsSync, readFileSync } = await import("node:fs");
  const d = mkdtempSync(join(tmpdir(), "rel-nm-")), repo = join(d, "repo"), liveDir = join(d, "live-rel");
  const lock = (v) => JSON.stringify({ packages: { "": { name: "x" }, "node_modules/a": { version: v } } });
  mkdirSync(repo); writeFileSync(join(repo, "package-lock.json"), lock("2.0.0"));
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
  git("init", "-q"); git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "x", "--allow-empty");
  git("add", "."); git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "lock");
  const sha = git("rev-parse", "HEAD");
  mkdirSync(join(repo, "node_modules")); writeFileSync(join(repo, "node_modules/.package-lock.json"), lock("1.0.0"));
  mkdirSync(join(liveDir, "node_modules/a"), { recursive: true }); writeFileSync(join(liveDir, "node_modules/.package-lock.json"), lock("2.0.0"));
  writeFileSync(join(liveDir, "node_modules/a/index.js"), "live");
  let installs = 0;
  const dir = build(sha, { repoDir: repo, dir: join(d, "r1"), liveDir, install: () => installs++ });
  assert.equal(installs, 0, "same lockfile as live: no npm ci");
  assert.equal(readFileSync(join(dir, "node_modules/a/index.js"), "utf8"), "live");
  writeFileSync(join(liveDir, "node_modules/.package-lock.json"), lock("3.0.0"));
  const dir2 = build(sha, { repoDir: repo, dir: join(d, "r2"), liveDir, install: () => installs++ });
  assert.equal(installs, 1, "no tree matches: npm ci");
  assert.equal(existsSync(join(dir2, "node_modules/a")), false);
});

// brook 2026-12-09 (Goal 2: "look at the 20 s chain check for anything that can run in parallel"): the symlink start
// check waits a fixed 2.5 s; it runs alongside the hub/session/page steps and is awaited before the verdict.
test("the chain check runs the 2.5 s symlink start check alongside the other steps", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../scripts/release-check.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /await step\("hub-service stays up/);
  assert.match(src, /await symlinkCheck;\nfinish\(\);/);
});

// brook 2026-12-09 (Goal 2, "skip npm ci when package-lock.json is unchanged"): npm never installs optional packages for
// other platforms (oxc's android/linux bindings), so a tree never equalled its own lockfile and every release ran npm ci.
test("sameLock ignores optional lockfile entries this platform did not install", () => {
  const d = mkdtempSync(join(tmpdir(), "rel-opt-"));
  const lock = (pk) => JSON.stringify({ packages: { "": { name: "x" }, ...pk } });
  writeFileSync(join(d, "installed.json"), lock({ "node_modules/a": { version: "1.0.0" } }));
  writeFileSync(join(d, "lock.json"), lock({ "node_modules/a": { version: "1.0.0" }, "node_modules/@x/android": { version: "1.0.0", optional: true } }));
  writeFileSync(join(d, "req.json"), lock({ "node_modules/a": { version: "1.0.0" }, "node_modules/b": { version: "1.0.0" } }));
  assert.equal(sameLock(join(d, "installed.json"), join(d, "lock.json")), true);
  assert.equal(sameLock(join(d, "installed.json"), join(d, "req.json")), false, "a missing required package still needs npm ci");
});

// brook 2026-12-10 (repo split 3b): "Release: scripts/release.mjs installs both at pinned SHAs on the Mac." A package in
// config release.packages (phi-personal) goes into the release at <release>/<name> at its main's sha, linked to that
// release's base, named in the release id (a new main of either releases), and listed once in Pi's settings packages.
test("released packages: placed in the release at their sha, in the release id, listed once in Pi settings", async () => {
  const { execFileSync } = await import("node:child_process");
  const { existsSync, readFileSync, realpathSync } = await import("node:fs");
  const { addPackages, packageShas, releaseId, listInPiSettings } = await import("../../scripts/release.mjs");
  const d = mkdtempSync(join(tmpdir(), "rel-pkg-")), src = join(d, "personal-src");
  const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", ...a], { encoding: "utf8" }).trim();
  mkdirSync(join(src, "plugins/foryou"), { recursive: true }); mkdirSync(join(src, "scripts"));
  writeFileSync(join(src, "package.json"), JSON.stringify({ name: "overlay", dependencies: { "@example/other-dep": "git+https://example.test/other.git#aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "base-package": "git+https://example.test/base.git#1234567890123456789012345678901234567890" } }));
  writeFileSync(join(src, "plugins/foryou/index.ts"), "export default () => {};\n");
  writeFileSync(join(src, "scripts/link-base.mjs"), `import { symlinkSync } from "node:fs"; symlinkSync(process.argv[2] + "/plugins/core", new URL("../plugins/core", import.meta.url).pathname);\n`);
  git(src, "init", "-q", "-b", "main"); git(src, "add", "."); git(src, "commit", "-qm", "p");
  const pkgs = packageShas([{ name: "personal", repo: src }], { mirror: n => join(d, "mirrors", `${n}.git`) });
  assert.equal(pkgs[0].sha, git(src, "rev-parse", "--short=12", "main"));
  const rel = join(d, "releases/x"); mkdirSync(join(rel, "plugins/core"), { recursive: true }); mkdirSync(join(rel, "node_modules/base"), { recursive: true }); writeFileSync(join(rel, "node_modules/base/package.json"), "{}");
  addPackages(rel, pkgs, { install: () => {} });
  assert.ok(existsSync(join(rel, "personal/plugins/foryou/index.ts")), "the package is in the release");
  assert.equal(realpathSync(join(rel, "personal/plugins/core")), realpathSync(join(rel, "plugins/core")), "linked to this release's base");
  writeFileSync(join(src, "scripts/4u.mjs"), "x"); git(src, "add", "."); git(src, "commit", "-qm", "s");
  const pkgs2 = packageShas([{ name: "personal", repo: src }], { mirror: n => join(d, "mirrors", `${n}.git`) });
  addPackages(rel, pkgs2, { install: () => {} });
  assert.equal(readFileSync(join(rel, "scripts/4u.mjs"), "utf8"), "x", "a package script keeps its release path (~/.phi/live/scripts/4u.mjs)");
  assert.equal(releaseId("abc", pkgs), `abc+personal-${pkgs[0].sha.slice(0, 8)}`);
  assert.equal(releaseId("abc", []), "abc", "no packages: the base sha alone, as before");
  const agent = join(d, "agent"); mkdirSync(agent); writeFileSync(join(agent, "settings.json"), JSON.stringify({ packages: ["../live", "npm:x"], theme: "t" }));
  assert.deepEqual(listInPiSettings(["personal"], agent, join(d, "live")), ["../live/personal"]);
  assert.deepEqual(listInPiSettings(["personal"], agent, join(d, "live")), [], "listed once");
  assert.deepEqual(JSON.parse(readFileSync(join(agent, "settings.json"), "utf8")), { packages: ["../live", "npm:x", "../live/personal"], theme: "t" });
});

// brook 2026-12-15: phi-personal #47 added @brooktang/kaji-quota, which the base does not have; packages get no install of
// their own, so account, image-gen and health failed to load in every candidate. Rule: a package's dependencies the base
// lacks are installed into its own node_modules; the base and what it already has are not.
test("released packages: dependencies the base lacks are installed into the package", async () => {
  const { execFileSync } = await import("node:child_process");
  const { addPackages, packageShas } = await import("../../scripts/release.mjs");
  const d = mkdtempSync(join(tmpdir(), "rel-deps-")), src = join(d, "personal-src");
  const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", ...a], { encoding: "utf8" }).trim();
  mkdirSync(src);
  writeFileSync(join(src, "package.json"), JSON.stringify({ name: "personal", dependencies: { base: "git+x", have: "1.0.0", need: "git+https://x/need.git#abc" } }));
  git(src, "init", "-q", "-b", "main"); git(src, "add", "."); git(src, "commit", "-qm", "p");
  const pkgs = packageShas([{ name: "personal", repo: src }], { mirror: n => join(d, "mirrors", `${n}.git`) });
  const rel = join(d, "releases/x"); mkdirSync(join(rel, "node_modules/have"), { recursive: true });
  writeFileSync(join(rel, "package.json"), JSON.stringify({ name: "base" })); writeFileSync(join(rel, "node_modules/have/package.json"), "{}");
  const calls = [];
  addPackages(rel, pkgs, { install: (to, deps) => calls.push([to, deps]) });
  assert.deepEqual(calls, [[join(rel, "personal"), [["need", "git+https://x/need.git#abc"]]]]);
  calls.length = 0; mkdirSync(join(rel, "node_modules/need")); writeFileSync(join(rel, "node_modules/need/package.json"), "{}");
  addPackages(rel, pkgs, { install: (to, deps) => calls.push([to, deps]) });
  assert.deepEqual(calls, [], "nothing missing: no install");
});

// brook 12-12: release a6458ab3 was pruned while a long-running pi still loaded code from it; its next subagent start
// failed with ERR_MODULE_NOT_FOUND. Rule: prune never deletes a release a running process uses (a live session's pid
// file names its code root; lsof adds open files and cwds), nor a link placed in releases/ by hand.
test("prune keeps releases a running process uses and hand-made links; deletes the other old ones", async t => {
	const { prune } = await import("../../scripts/release.mjs"), { releasesInUse } = await import("../../scripts/release-run-files.mjs");
	const { rmSync, existsSync, utimesSync } = await import("node:fs");
	const h = mkdtempSync(join(tmpdir(), "phi-prune-")); t.after(() => rmSync(h, { recursive: true, force: true }));
	const dir = join(h, "releases"), run = join(h, "run");
	const names = ["r1", "r2", "r3", "r4", "r5", "r6", "r7"];
	names.forEach((n, i) => { mkdirSync(join(dir, n, "plugins"), { recursive: true }); utimesSync(join(dir, n), 1000 + i, 1000 + i); });
	symlinkSync(join(dir, "r7"), join(dir, "stopgap"));
	mkdirSync(run);
	writeFileSync(join(run, "101.json"), JSON.stringify({ pid: 101, sessionId: "s-old", root: join(dir, "r1") }));   // alive
	writeFileSync(join(run, "102.json"), JSON.stringify({ pid: 102, sessionId: "s-gone", root: join(dir, "r2") }));  // exited
	const used = releasesInUse(dir, { runDir: run, processes: { alive: pid => pid === 101, starts: () => new Map() }, scan: () => ({ status: 0, stdout: `p101\nfcwd\nn/elsewhere/x\nf3\nn${join(dir, "r3/plugins/remote/hub/hub-service.ts")}\n` }) });
	assert.deepEqual([...used].sort(), [join(dir, "r1"), join(dir, "r3")]);
	await prune([join(dir, "r7"), join(dir, "r6")], { dir, inUse: () => used });
	const left = names.filter(n => existsSync(join(dir, n)));
	assert.deepEqual(left, ["r1", "r3", "r5", "r6", "r7"], "kept: in use (r1 session, r3 open file), newest (r5), live and previous (r7, r6)");
	assert.ok(existsSync(join(dir, "stopgap")), "a hand-made link is never pruned");
});

// 2026-12-24: a pid file from Oct 31 without a root, its pid now assistantd's, stopped every cleanup (7 releases, 2.8 GB).
// Rule: a pid file last written before the process with that pid started is a dead session's. Unsure = still the session's.
test("a pid file older than its process is skipped; a live session's without a root still stops the cleanup", async () => {
	const { releasesInUse } = await import("../../scripts/release-run-files.mjs");
	const h = mkdtempSync(join(tmpdir(), "rel-")), dir = join(h, "releases"), runDir = join(h, "run"); mkdirSync(runDir);
	const wrote = Date.parse("2026-10-31T19:00:00Z") / 1000, file = join(runDir, "48608.json");
	writeFileSync(file, JSON.stringify({ pid: 48608, sessionId: "loop" })); utimesSync(file, wrote, wrote);
	const used = startedAt => releasesInUse(dir, { runDir, processes: { alive: () => true, starts: () => new Map(startedAt ? [[48608, startedAt]] : []) }, scan: () => ({ status: 0, stdout: "p1\nfcwd\nn/elsewhere\n" }) });
	assert.equal(used(Date.parse("2026-12-24T04:20:39Z")).size, 0);
	for (const at of [wrote * 1000 - 5000, wrote * 1000 + 5000, undefined]) assert.throws(() => used(at), /unknown release root/);
	writeFileSync(file, "{half"); assert.throws(() => used(undefined), /unknown release root/, "a running process's broken file");
	assert.throws(() => releasesInUse(dir, { runDir: join(h, "none") }), /ENOENT/, "a folder that cannot be read");
});
// tools 2026-12-25: a live Pi without a run file is logged once, not at every release, and cleanup goes on.
test("a live pi without a run file is logged once; one with a file or just started is not", async () => {
	const { logPisWithoutFile } = await import("../../scripts/release-run-files.mjs");
	const runDir = mkdtempSync(join(tmpdir(), "rel-nofile-")); writeFileSync(join(runDir, "101.json"), "{}");
	const said = [], now = Date.parse("Fri Dec 25 14:00:00 2026");
	const stdout = "  101 Thu Dec 24 15:30:52 2026     pi\n  102 Thu Dec 24 15:31:38 2026     /opt/homebrew/bin/pi\n  103 Fri Dec 25 13:59:30 2026     pi\n  104 Thu Dec 24 15:31:38 2026     /x/cli-proxy-api\n";
	const run = (known, r = { status: 0, stdout }) => logPisWithoutFile(known, { runDir, now, scan: () => r, say: m => said.push(m) });
	const known = run([]);
	assert.deepEqual(known, ["102 since Thu Dec 24 15:31:38 2026"]);
	assert.equal(said.length, 1); assert.match(said[0], /pi 102 .*no run file/);
	assert.deepEqual(run(known), known); assert.equal(said.length, 1, "not again");
	assert.deepEqual(run(known, { status: 1, stdout: "" }), known, "ps failed: nothing forgotten");
});
test("prune skips incomplete process scans without failing the release", async t => {
	const { prune } = await import("../../scripts/release.mjs"), { releasesInUse } = await import("../../scripts/release-run-files.mjs");
	const { readdirSync, rmSync } = await import("node:fs");
	const h = mkdtempSync(join(tmpdir(), "prune-scan-"));
	t.after(() => rmSync(h, { recursive: true, force: true }));
	const dir = join(h, "releases"), runDir = join(h, "run");
	mkdirSync(runDir);
	const names = ["a", "b", "c", "d"];
	for (const name of names) mkdirSync(join(dir, name), { recursive: true });
	const snapshot = { status: 0, stdout: "p12\nfcwd\nn/elsewhere\nf3\nn" + join(dir, "a/file") + "\n", stderr: "" };
	const scan = result => releasesInUse(dir, { runDir, processes: { alive: () => true, starts: () => new Map() }, scan: () => result });
	const keepAll = async result => {
		await prune([], { dir, inUse: () => scan(result) });
		assert.deepEqual(readdirSync(dir).sort(), names);
	};
	for (const issue of [
		{ status: 1 }, { status: null, signal: "SIGTERM" }, { error: Error("timeout") },
		{ stderr: "warning" }, { stdout: "" }, { stdout: "p12\nfcwd\n" },
		{ stdout: "p12\nn/foo" }, { stdout: "warning\np12\nn/foo\n" },
	]) await keepAll({ ...snapshot, ...issue });
	assert.deepEqual([...scan(snapshot)], [join(dir, "a")]);
	// 2026-12-24: macOS lsof prints a bare "n" for a descriptor without a name (162 of 20387). Read as a broken scan, it
	// skipped every prune: 10 releases, 4 GB.
	const unnamed = { ...snapshot, stdout: snapshot.stdout.replace("f3\n", "f30\nn\nf3\n") };
	assert.deepEqual([...scan(unnamed)], [join(dir, "a")]);
	await keepAll({ ...snapshot, stdout: "p12\nf30\nn\n" });
	const record = join(runDir, "12.json");
	for (const value of ["{", '{"pid":12}', '{"pid":13,"root":"/other"}']) {
		writeFileSync(record, value);
		await keepAll(snapshot);
	}
	rmSync(runDir, { recursive: true });
	await keepAll(snapshot);
});

// brook 12-12: the watch ran from the release before the flip, so #280 (a failure must hold 2 checks) never ran and one
// 5 s timeout rolled back b2ef0919. Rule: the watch runs from the new release, falling back to the one before.
test("the watch after a flip runs the new release's script", async t => {
	const { watcherFor } = await import("../../scripts/release.mjs");
	const { rmSync } = await import("node:fs");
	const h = mkdtempSync(join(tmpdir(), "phi-watcher-")); t.after(() => rmSync(h, { recursive: true, force: true }));
	const [a, b] = ["a", "b"].map(n => join(h, n)); for (const d of [a, b]) mkdirSync(join(d, "scripts"), { recursive: true });
	writeFileSync(join(a, "scripts/release-watch.mjs"), "");
	assert.equal(watcherFor(b, a), join(a, "scripts/release-watch.mjs"), "new release has none: the one before");
	writeFileSync(join(b, "scripts/release-watch.mjs"), "");
	assert.equal(watcherFor(b, a), join(b, "scripts/release-watch.mjs"));
});
