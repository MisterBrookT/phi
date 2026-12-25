// @area tools @speed pr
// brook 2026-12-24 (no-pin): the release takes the newest main of phi and of each package and checks them as a pair; the
// package does not choose the phi commit. A failed pair leaves the last good one live, is not tried again until either side
// moves, and the refusal names what moved. Checks that run out of time: flow-release-late.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LATE } from "../../scripts/release-check.mjs";
import { movedSides } from "../../scripts/release.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

test("movedSides names each side that differs from live", () => {
	assert.equal(movedSides("aaaaaaaaaaaa+personal-22222222", "aaaaaaaaaaaa+personal-11111111"), "personal 11111111 -> 22222222");
	assert.equal(movedSides("bbbbbbbbbbbb+personal-11111111", "aaaaaaaaaaaa+personal-11111111"), "phi aaaaaaaa -> bbbbbbbb");
	assert.equal(movedSides("bbbbbbbbbbbb+personal-22222222", "aaaaaaaaaaaa+personal-11111111"), "phi aaaaaaaa -> bbbbbbbb, personal 11111111 -> 22222222");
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
		"scripts/rust-build.mjs": "", "scripts/release-check.mjs": `import { readFileSync } from "node:fs"; export const LATE = ${LATE}; if (process.argv[1]?.endsWith("release-check.mjs")) { const v = readFileSync(${JSON.stringify(join(d, "verdict"))}, "utf8"); if (v !== "0") console.error("[release-check] FAIL: " + "step x: broken"); process.exit(Number(v)); }`,
	});
	mkdirSync(join(base, "node_modules")); writeFileSync(join(base, "node_modules/.package-lock.json"), lock);
	for (const n of ["jiti", "@earendil-works"]) if (existsSync(join(root, "node_modules", n))) symlinkSync(join(root, "node_modules", n), join(base, "node_modules", n));
	// The package still names an old phi commit: it must not choose the base.
	commit(pkg, { "package.json": JSON.stringify({ name: "pkg", phi: { base: `git+https://github.com/MisterBrookT/phi.git#${"1".repeat(40)}` } }) });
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
	const rollback = () => spawnSync(process.execPath, [join(base, "scripts/release.mjs"), "--rollback"], { encoding: "utf8", env });
	return { base, pkg, home, bin, env, commit, run, id, live, rollback };
}

test("the newest pair goes live whatever the package pins; a red pair keeps the last good one, once, naming what moved", t => {
	const r = rig(t), first = r.id();
	let o = r.run(0); assert.equal(r.live(), first, o.out);
	r.commit(r.pkg, { a: "1" }); const red = r.id();
	o = r.run(1);
	assert.equal(o.code, 1, o.out); assert.equal(r.live(), first, "the last good pair stays live");
	assert.match(o.out, /refused: .*step x: broken \(moved: personal \w{8} -> \w{8}\)/);
	o = r.run(0); assert.doesNotMatch(o.out, /building/, "a refused pair is not retried"); assert.equal(r.live(), first);
	r.commit(r.base, { b: "1" });
	o = r.run(0); assert.equal(r.live(), r.id(), o.out); assert.notEqual(r.live(), red);
	assert.ok(!existsSync(join(r.home, "../deployed")), "a scratch release never deploys the relay");
	assert.ok(existsSync(join(r.bin, "phi-hub-0000000000000000")), "a scratch release never prunes the shared binaries");
	o = r.rollback(); assert.equal(r.live(), first, o.stdout + o.stderr);
	o = r.run(0); assert.equal(r.live(), first, "the rolled-back pair is held");
});

// tools 2026-12-24: a rehearsal under /tmp (a symlink on macOS) skipped the upgrade check, and its exit 0 read as a pass.
test("a release check started through a symlinked folder runs, instead of exiting 0 unchecked", t => {
	const d = mkdtempSync(join(tmpdir(), "phi-link-")); t.after(() => rmSync(d, { recursive: true, force: true }));
	symlinkSync(root, join(d, "release"));
	const r = spawnSync(process.execPath, [join(d, "release/scripts/upgrade-check.mjs")], { encoding: "utf8" });
	assert.equal(r.status, 2, r.stderr); assert.match(r.stderr, /usage/);
});

// 2026-12-25 (tools): the real --follow waits for the quiet time on a fresh pi-x merge, then takes it once it is old enough.
test("--follow waits for a fresh package merge, and releases it once main is quiet", t => {
	const r = rig(t);
	r.commit(r.pkg, { "a.txt": "1" }); r.run(0);
	const first = r.live(); assert.equal(first, r.id());
	const config = quietS => { for (const h of [r.env.HOME + "/.phi", r.home]) { const c = JSON.parse(readFileSync(join(h, "config.json"), "utf8")); c.release.quietS = quietS; writeFileSync(join(h, "config.json"), JSON.stringify(c)); } };
	config(280); r.commit(r.pkg, { "a.txt": "2" });
	assert.match(r.run(0).out, /main moved \d+ s ago; building once it is quiet for 280 s/);
	assert.equal(r.live(), first);
	config(0); r.run(0);
	assert.equal(r.live(), r.id());
});
