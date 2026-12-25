// @area tools @speed pr
// tools 2026-12-24: in one night three pairs were refused with "over 60 s" while every finished step was ok. A check that
// only runs out of time is no verdict: the same pair is retried later on a quiet machine, from the third time every hour; a step
// that failed refuses at once. The real release.mjs runs here in a scratch home; only the checks are stand-ins.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { kvGet, kvSet } from "../../plugins/core/phidb.ts";
import { isTimeout, LATE } from "../../scripts/release-check.mjs";
import { CHECK_TRIES, lateCheckStep, lateCheckWait, slowestStep } from "../../scripts/release.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

test("only a wait that ran out counts as a timeout", () => {
	for (const why of ["the phone page lists the session: page.waitForSelector: Timeout 15000ms exceeded.", "a phone prompt is answered: timed out: the answer on the hub", "pi starts on the live release: timed out after 60 s: session start (step took 60.0 s)"]) assert.ok(isTimeout(why), why);
	for (const why of ["the phone page lists the session: page error: x is not defined", "a phone prompt is answered: prompt HTTP 500", "every extension that loaded before is still loaded: tools gone after the upgrade: job"]) assert.ok(!isTimeout(why), why);
});

test("a late check waits 5 min, 10 min, then an hour each time, for a quiet machine; the third timeout is told once; a new pair starts over", () => {
	let row = null; const waits = [], told = [];
	for (let i = 1; i <= 5; i++) { const step = lateCheckStep(row, "pair", 1000); row = step.row; waits.push((row.next - 1000) / 60_000); told.push(step.tell); }
	assert.deepEqual(waits, [5, 10, 60, 60, 60]); assert.deepEqual(told, [false, false, true, false, false]);
	const quiet = { load: 1, cpus: 10 };
	assert.match(lateCheckWait(row, "pair", { now: row.next - 1, ...quiet }), /^waiting, next try at \d\d:\d\d /);
	assert.match(lateCheckWait(row, "pair", { now: row.next, load: 9, cpus: 10 }), /^waiting, next try on a quiet machine/);
	assert.equal(lateCheckWait(row, "pair", { now: row.next, ...quiet }), "");
	assert.equal(lateCheckWait(row, "other", { now: 0, load: 99, cpus: 1 }), "");
	assert.equal(lateCheckStep(row, "other", 0).row.tries, 1);
});

test("the slowest step is named, finished or not", () => {
	const out = "[release-check] ok   hub stays up (48.4 s)\n[release-check] ok   hub starts (0.6 s)\n";
	assert.equal(slowestStep(`${out}[release-check] FAIL: over 60 s: Pi session starts (14.4 s, not finished)`), "hub stays up (48.4 s)");
	assert.equal(slowestStep(`${out}[release-check] FAIL: over 60 s: Pi session starts (50.1 s, not finished), page (2.0 s, not finished)`), "Pi session starts (50.1 s)");
	assert.equal(slowestStep("[upgrade-check] FAIL pi starts: timed out after 60 s: session start (step took 60.0 s)"), "pi starts (60.0 s)");
	assert.equal(slowestStep("nothing"), "");
});

/** Two real git repos and the real release.mjs in a scratch home; only the checks inside the candidate are stand-ins. */
function rig(t) {
	const d = realpathSync(mkdtempSync(join(tmpdir(), "phi-pair-"))), base = join(d, "base"), pkg = join(d, "pkg"), home = join(d, "phi");
	t.after(() => rmSync(d, { recursive: true, force: true }));
	const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.email=t@example.test", "-c", "user.name=t", "-c", "core.hooksPath=/dev/null", ...a], { encoding: "utf8" }).trim();
	const commit = (cwd, files) => { for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), text); } git(cwd, "add", "-A"); git(cwd, "commit", "-qm", "c"); return git(cwd, "rev-parse", "HEAD"); };
	for (const p of [base, pkg, home]) mkdirSync(p);
	for (const p of [base, pkg]) git(p, "init", "-q", "-b", "main");
	for (const p of ["scripts", "plugins/core"]) cpSync(join(root, p), join(base, p), { recursive: true });
	cpSync(join(root, "plugins/remote/hub/rust-bin.ts"), join(base, "plugins/remote/hub/rust-bin.ts"));
	const lock = JSON.stringify({ lockfileVersion: 3, packages: {} });
	rmSync(join(base, "scripts/upgrade-check.mjs")); rmSync(join(base, "scripts/jiti-warm.mjs"));
	commit(base, {
		"package.json": JSON.stringify({ name: "base", type: "module" }), "package-lock.json": lock, ".gitignore": "node_modules\n",
		"plugins/remote/transports/index.ts": `export const enabledDeploys = () => [{ name: "relay", inputs: /./, script: "scripts/deploy-mark.mjs", kv: "relay" }];`,
		"scripts/deploy-mark.mjs": `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(join(d, "deployed"))}, "");`,
		"scripts/rust-build.mjs": "", "scripts/release-check.mjs": `import { readFileSync } from "node:fs"; export const LATE = ${LATE};
if (process.argv[1].endsWith("release-check.mjs")) { const v = readFileSync(${JSON.stringify(join(d, "verdict"))}, "utf8"); if (v !== "0") console.error("[release-check] FAIL: " + (v === "${LATE}" ? "over 60 s" : "step x: broken")); process.exit(Number(v)); }`,
	});
	mkdirSync(join(base, "node_modules")); writeFileSync(join(base, "node_modules/.package-lock.json"), lock);
	for (const n of ["jiti", "@earendil-works"]) if (existsSync(join(root, "node_modules", n))) symlinkSync(join(root, "node_modules", n), join(base, "node_modules", n));
	commit(pkg, { "package.json": JSON.stringify({ name: "pkg" }) });
	const bin = join(d, "bin"); mkdirSync(bin); writeFileSync(join(bin, "phi-hub-0000000000000000"), "");
	const config = join(d, "home/.phi"); mkdirSync(config, { recursive: true });
	for (const h of [config, home]) writeFileSync(join(h, "config.json"), JSON.stringify({ release: { loadPerCpu: 20, quietS: 0, packages: [{ name: "personal", repo: pkg }] } }));
	const env = { ...process.env, HOME: join(d, "home"), PHI_HOME: home, PI_CODING_AGENT_DIR: join(d, "agent"), PHI_RELEASE_HOME: home, PHI_BIN_DIR: bin, PHI_RELEASE_REPO: base, PHI_RELEASE_NO_GATE: "" };
	const run = verdict => {
		writeFileSync(join(d, "verdict"), String(verdict));
		const r = spawnSync(process.execPath, [join(base, "scripts/release.mjs"), "--follow"], { encoding: "utf8", env: { ...env, PHI_RELEASE_HEAD: git(base, "rev-parse", "HEAD") } });
		return { code: r.status, out: r.stdout + r.stderr };
	};
	const id = () => `${git(base, "rev-parse", "--short=12", "HEAD")}+personal-${git(pkg, "rev-parse", "HEAD").slice(0, 8)}`;
	const live = () => { try { return basename(readlinkSync(join(home, "live"))); } catch { return ""; } };
	const status = () => { const x = spawnSync(process.execPath, [join(base, "scripts/release.mjs"), "--status"], { encoding: "utf8", env }); return x.stdout + x.stderr; };
	/** The retry's wait is over, on a quiet machine. */
	const due = () => { const row = kvGet("release-check-late", null, home); kvSet("release-check-late", { ...row, next: 0 }, home); };
	return { base, pkg, home, bin, env, commit, run, id, live, due, status };
}

test("a timeout is retried with the same build, hourly after the third; a failed step is refused, also after timeouts; scratch runs touch nothing shared", t => {
	const r = rig(t), first = r.id(), kv = k => kvGet(k, null, r.home);
	let o = r.run(0); assert.equal(r.live(), first, o.out);
	assert.ok(existsSync(join(r.bin, "phi-hub-0000000000000000")), "a scratch release never prunes the shared binaries");
	assert.ok(!existsSync(join(r.home, "../deployed")), "a scratch release never deploys the relay");
	r.commit(r.pkg, { a: "1" });
	o = r.run(LATE); assert.equal(o.code, 0, o.out); assert.match(o.out, /ran out of time \(try 1\)/); assert.match(r.status(), /waiting, next try at/);
	kvSet("release-checked", { at: 0 }, r.home);
	o = r.run(0); assert.doesNotMatch(o.out, /building/, "it waits before the retry"); assert.equal(r.live(), first);
	assert.ok(kv("release-checked").at > 0, "a waiting pair still counts as a finished check, so 'release checks stopped' stays quiet");
	const mark = join(r.home, "releases", r.id(), "mark"); writeFileSync(mark, "");
	for (let i = 2; i <= CHECK_TRIES + 1; i++) {
		r.due(); o = r.run(LATE); assert.equal(o.code, 0, o.out); assert.match(o.out, new RegExp(`reusing the finished build[\\s\\S]*try ${i}\\)`)); assert.ok(existsSync(mark), "not built again");
		if (i < CHECK_TRIES) assert.equal(kv("release-refusal"), null);
	}
	const told = kv("release-refusal"); assert.equal(told.late, true); assert.match(told.why, /ran out of time 3 times/, "said at the third timeout, not again at the fourth");
	assert.match(r.status(), /waiting, next try at/); assert.doesNotMatch(r.status(), /refused/);
	r.due(); o = r.run(1); assert.equal(o.code, 1); assert.match(o.out, /refused: .*step x: broken/, "a real failure after timeouts refuses");
	assert.equal(kv("release-refusal").late, undefined); assert.ok(!existsSync(mark));
	o = r.run(0); assert.doesNotMatch(o.out, /building/, "a refused pair is not retried"); assert.equal(r.live(), first);
	r.commit(r.pkg, { a: "2" }); r.run(LATE); const waiting = join(r.home, "releases", r.id()); assert.ok(existsSync(waiting));
	r.commit(r.pkg, { a: "3" }); o = r.run(LATE); assert.match(o.out, /try 1\)/); assert.ok(!existsSync(waiting), "a newer commit replaces the waiting pair and its build");
	r.due(); o = r.run(0); assert.equal(r.live(), r.id(), o.out); assert.equal(kv("release-check-late"), null);
});
