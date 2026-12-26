// @area tools @speed pr
// Release design step 2 (tools 2026-12-26): "the Mac downloads the package and compares it, but still builds and releases its
// own." Rules: the comparison runs beside the release and never delays, holds or fails it; only a package of this repo's own
// branches and workflows, with GitHub's sha256, is opened; a failed download is tried again at the next ticks, then given up
// for that release; every file that differs has a cause or is a difference; binaries with other bytes must behave the same.
import "../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { binaryCause, compareBinaries, compareCode, compareOnce, due, pick, STARTS, startCompare, step, TRIES } from "../../scripts/release-compare.mjs";
import { pack } from "../../scripts/release-package.mjs";

const tmp = t => { const d = mkdtempSync(join(tmpdir(), "phi-cmp-")); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const REPO = "me/phi", MIN = 60_000;
const artifact = (id, more = {}) => ({ id, digest: `sha256:${"a".repeat(64)}`, expired: false, created_at: `2026-12-26T0${id}:00:00Z`, workflow_run: { id, repository_id: 1, head_repository_id: 1 }, ...more });
const run = (more = {}) => ({ path: ".github/workflows/pr.yml", event: "pull_request", head_branch: "fix/a", repository: { full_name: REPO }, head_repository: { full_name: REPO }, ...more });

test("only a package of this repo's own branches and its two workflows is taken, the newest first", () => {
	const of = runs => pick(Object.keys(runs).map(id => artifact(Number(id))), id => runs[id], REPO);
	assert.deepEqual(of({ 1: run(), 2: run() }), { id: 2, digest: "a".repeat(64), from: "pr" });
	const main = { path: ".github/workflows/package.yml", event: "push", head_branch: "main" };
	assert.equal(of({ 1: run(main) }).from, "main");
	for (const [why, bad] of Object.entries({
		"a fork": run({ head_repository: { full_name: "other/phi" } }), "another workflow": run({ path: ".github/workflows/x.yml" }),
		"another event": run({ event: "workflow_dispatch" }), "the main workflow on a branch": run({ ...main, head_branch: "x" }),
	})) assert.equal(of({ 1: bad }), undefined, why);
	for (const more of [{ expired: true }, { digest: null }, { workflow_run: { id: 1, repository_id: 1, head_repository_id: 2 } }])
		assert.equal(pick([artifact(1, more)], () => run(), REPO), undefined, JSON.stringify(more));
});

test("a failed download is tried again at the next tick, then given up; a finished one never starts again", () => {
	let row = { sha: "s", at: 0, tries: 0, fails: [] };
	for (let i = 1; i <= TRIES; i++) {
		assert.equal(due(row, null, { now: i * 15_000 }), true, `try ${i}`);
		row = step(row, { error: "connection reset" }, i * 15_000);
	}
	assert.equal(row.result, "gave up"); assert.equal(row.fails.length, TRIES); assert.deepEqual(row.fails[0], { at: 15_000, why: "connection reset" });
	assert.equal(due(row, null, { now: 1e12 }), false);
	const ok = step({ sha: "s", at: 0, tries: 1, fails: [{}] }, { from: "pr", seconds: 6, explained: [], differences: [] }, 5);
	assert.deepEqual([ok.result, ok.tries, ok.seconds, ok.from, ok.fails.length], ["same", 2, 6, "pr", 1]);
	assert.equal(step({ sha: "s", at: 0, tries: 0, fails: [] }, { differences: ["a: only on the Mac"] }).result, "different");
	// Not packaged yet (main is building it): asked again a minute later for 20 min, and it is no failed download.
	const wait = step({ sha: "s", at: 0, tries: 0, fails: [] }, { missing: true }, MIN);
	assert.deepEqual([wait.result, wait.tries, due(wait, null, { now: MIN + 1 }), due(wait, null, { now: 2 * MIN })], [undefined, 0, false, true]);
	assert.equal(step(wait, { missing: true }, 21 * MIN).result, "no package");
	// One at a time; one that died or hangs over 10 min does not block the next.
	assert.equal(due(undefined, { pid: 1, at: 0 }, { now: MIN, alive: () => true }), false);
	assert.equal(due(undefined, { pid: 1, at: 0 }, { now: MIN, alive: () => false }), true);
	assert.equal(due(undefined, { pid: 1, at: 0 }, { now: 11 * MIN, alive: () => true }), true);
	// One that crashes before it writes its row is not started for good; the next release starts fresh.
	assert.equal(due(undefined, { pid: 1, at: 0, sha: "s", n: STARTS }, { sha: "s", now: MIN }), false);
	assert.equal(due(undefined, { pid: 1, at: 0, sha: "s", n: STARTS }, { sha: "next", now: MIN }), true);
});

test("file by file: content, mode and missing files count; only the Mac's own marks are explained", t => {
	const d = tmp(t), a = join(d, "a"), b = join(d, "b");
	for (const x of [a, b]) { mkdirSync(join(x, "scripts"), { recursive: true }); writeFileSync(join(x, "scripts/x.mjs"), "1"); writeFileSync(join(x, "same"), "1"); }
	mkdirSync(join(a, "bin")); writeFileSync(join(a, "bin/phi-hub-1"), "x"); mkdirSync(join(b, "node_modules")); writeFileSync(join(b, "node_modules/m"), "x");
	writeFileSync(join(b, "RELEASE"), "sha"); writeFileSync(join(b, ".release-ok"), "now");
	const same = compareCode(a, b);
	assert.deepEqual(same.differences, []);
	assert.deepEqual(same.explained.map(e => e.file), [".release-ok", "RELEASE"]); assert.ok(same.explained.every(e => e.cause));
	// The first real comparison (101ac17967ce) met what the relay deploy writes into the live folder; nothing else there is excused.
	const wrangler = "plugins/remote/transports/cloudflare/worker/.wrangler";
	for (const f of [".shots/one-spinner-390.png", `${wrangler}/installed-web.ts`]) { mkdirSync(join(b, f, ".."), { recursive: true }); writeFileSync(join(b, f), "x"); }
	const deployed = compareCode(a, b);
	assert.deepEqual(deployed.differences, []); assert.equal(deployed.explained.length, 4);
	for (const f of [".shots/x.mjs", `${wrangler}/other.ts`]) writeFileSync(join(b, f), "x");
	assert.deepEqual(compareCode(a, b).differences, [".shots/x.mjs: only on the Mac", `${wrangler}/other.ts: only on the Mac`]);
	for (const f of [".shots", "plugins"]) rmSync(join(b, f), { recursive: true });
	chmodSync(join(b, "scripts/x.mjs"), 0o755); writeFileSync(join(b, "same"), "2"); writeFileSync(join(b, "extra"), ""); writeFileSync(join(a, "RELEASED"), "");
	assert.deepEqual(compareCode(a, b).differences, ["RELEASED: only in the package", "extra: only on the Mac", "same: different content or mode", "scripts/x.mjs: different content or mode"]);
});

test("binaries with other bytes need a cause and the same behaviour, and that pair runs once", t => {
	const d = tmp(t), pkg = join(d, "pkg"), binDir = join(d, "mac"), names = ["phi-hub-1", "phi-term-host-2"];
	const build = (dir, text) => { mkdirSync(dir, { recursive: true }); for (const n of names) writeFileSync(join(dir, n), text); };
	const go = (behave, known) => compareBinaries({ pkg, binDir, names, known, behave });
	build(join(pkg, "bin"), "\0/rustc/20ddd01716a8/x\0/Users/runner/.cargo/y"); build(binDir, "\0/rustc/59807616e1fa/x\0/Users/brook/.cargo/y");
	let runs = 0; const same = () => { runs++; return { ok: true, said: "ok" }; };
	const r = go(same);
	assert.deepEqual(r.differences, []); assert.equal(r.explained.length, 2); assert.match(r.explained[0].cause, /Rust compiler: \/rustc\/20ddd01716a8 here \/rustc\/59807616e1fa; builder's home folder/);
	assert.equal(runs, 2); go(same, r.known); assert.equal(runs, 2, "the same pair is not run again");
	assert.match(go(b => ({ ok: b === binDir, said: "no echo" })).differences.join(), /do not behave the same: package no echo; Mac ok/);
	assert.equal(binaryCause(Buffer.from("a"), Buffer.from("b")), "");
	build(binDir, "other"); assert.match(go(same).differences.join(), /no cause found/);
	rmSync(join(pkg, "bin/phi-hub-1")); assert.match(go(same).differences.join(), /the package has phi-term-host-2/);
});

test("one real pass through gh: a good package is the same; a changed zip or a broken download is an error, a missing one is not", t => {
	const d = tmp(t), src = join(d, "src"), dir = join(d, "release"), binDir = join(d, "bin"), up = join(d, "up"), fake = join(d, "fake"), name = "phi-hub-1";
	const git = (...a) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd: src, encoding: "utf8" }).trim();
	for (const x of [src, binDir, fake]) mkdirSync(x, { recursive: true });
	writeFileSync(join(src, "a.txt"), "1"); git("init", "-q"); git("add", "."); git("commit", "-qm", "one"); writeFileSync(join(binDir, name), "bin", { mode: 0o755 });
	const { tree } = pack({ repoDir: src, out: up, binaries: [join(binDir, name)] });
	mkdirSync(join(dir, "node_modules"), { recursive: true }); cpSync(join(src, "a.txt"), join(dir, "a.txt")); writeFileSync(join(dir, "RELEASE"), "x");
	const zip = join(fake, "zip"); execFileSync("zip", ["-qj", `${zip}.zip`, join(up, `phi-${tree}.tar.gz`), join(up, `phi-${tree}.tar.gz.sha256`)]); cpSync(`${zip}.zip`, zip);
	const list = digest => writeFileSync(join(fake, "list"), JSON.stringify({ artifacts: digest ? [artifact(7, { digest })] : [] }));
	const good = `sha256:${createHash("sha256").update(readFileSync(zip)).digest("hex")}`; list(good); writeFileSync(join(fake, "run"), JSON.stringify(run()));
	writeFileSync(join(fake, "gh"), `#!/bin/sh\ncase "$2" in *"artifacts?name=phi-${tree}"*) cat ${fake}/list;; */actions/runs/7) cat ${fake}/run;; */artifacts/7/zip) [ -f ${fake}/down ] && { echo reset >&2; exit 1; }; cat ${fake}/zip;; *) exit 9;; esac\n`, { mode: 0o755 });
	const path = process.env.PATH; process.env.PATH = `${fake}${delimiter}${path}`; t.after(() => { process.env.PATH = path; });
	const go = () => compareOnce({ dir, tree, repo: REPO, work: join(d, "work"), binDir, names: [name], known: [], behave: () => assert.fail("equal binaries are not run") });
	const r = go(); assert.deepEqual([r.differences, r.from, r.explained.map(e => e.file)], [[], "pr", ["RELEASE"]]); assert.ok(r.seconds >= 0);
	list(`sha256:${"0".repeat(64)}`); assert.throws(go, /sha256 is not the one GitHub names/); assert.ok(!existsSync(join(d, "work/phi")), "not opened");
	list(good); writeFileSync(join(fake, "down"), ""); assert.throws(go);
	list(""); assert.deepEqual(go(), { missing: true });
});

test("release.mjs loads the comparison only after the flip, guarded: a broken comparison file cannot stop a release", () => {
	const src = readFileSync(new URL("../../scripts/release.mjs", import.meta.url), "utf8");
	assert.doesNotMatch(src, /^import .*release-compare/m);
	assert.match(src, /try \{ await \(await import\("\.\/release-compare\.mjs"\)\)\.startCompare/);
	const calls = [...src.matchAll(/await comparePackage\(/g)].map(m => m.index);
	assert.equal(calls.length, 2, "the tick that finds it live, and right after the flip");
	assert.ok(calls[1] > src.lastIndexOf("flip(live, dir)"));
});

test("starting it never throws into the release, and a pair or a scratch home starts nothing", async t => {
	const d = tmp(t), said = []; mkdirSync(join(d, "scripts")); writeFileSync(join(d, "scripts/release-compare.mjs"), "");
	await startCompare({ sha: "0123456789ab", dir: d, repoDir: join(d, "no-repo"), home: d, log: m => said.push(m) });
	assert.match(said.join(), /did not start/);
	await startCompare({ sha: "0123+pi-x-4567", dir: d, repoDir: "/none", home: d, log: () => assert.fail("a pair") });
	process.env.PHI_RELEASE_HOME = d; t.after(() => { delete process.env.PHI_RELEASE_HOME; });
	await startCompare({ sha: "0123456789ab", dir: d, repoDir: "/none", home: d, log: () => assert.fail("a scratch home") });
});

test("both jobs name the package after the tree; main builds one only when no PR did, read only and without secrets", () => {
	const yml = f => parse(readFileSync(new URL(`../../.github/workflows/${f}`, import.meta.url), "utf8")), pr = yml("pr.yml").jobs["release-package"], main = yml("package.yml");
	assert.match(pr.steps.find(s => s.id === "tree").run, /HEAD\^\{tree\}/); assert.equal(pr.steps.at(-1).with.name, "phi-${{ steps.tree.outputs.id }}");
	assert.deepEqual(main.on, { push: { branches: ["main"] } }); assert.deepEqual(main.permissions, { contents: "read", actions: "read" });
	assert.equal(main.jobs.build.if, "needs.find.outputs.n == '0'"); assert.equal(main.jobs.build.steps.at(-1).with.name, "phi-${{ needs.find.outputs.tree }}");
	assert.equal(main.jobs.build.steps[0].with["persist-credentials"], false); assert.doesNotMatch(JSON.stringify(main), /secrets\./);
});
