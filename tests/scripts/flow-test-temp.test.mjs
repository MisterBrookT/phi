// @area tools @speed commit
// @passes-on-base 2027-01-02 it failed only when the run's process number ends in 222: its folder is then named <..>222-xxxxxx
// tools 2026-12-25: the Mac's temp folder held 377,754 entries, many from killed test runs, and one listing of it used up a whole
// release check. Rules: a run puts everything in one root, $TMPDIR/pt/<pid>-xxxxxx, and removes it when it ends; the next run removes
// what a killed run left, its tmux servers first, by full path; a live run's root stays; only `pt` is ever listed.
import "../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { inTestRoot, makeTestRoot, rootBase, sweepTestRoots } from "../../scripts/test-temp.mjs";

const mod = JSON.stringify(new URL("../../scripts/test-temp.mjs", import.meta.url).href), hermetic = join(import.meta.dirname, "../helpers/hermetic.mjs");
const hasTmux = spawnSync("tmux", ["-V"]).status === 0;
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (f, what) => { for (const end = Date.now() + 10_000; Date.now() < end; await new Promise(r => setTimeout(r, 30))) if (f()) return; assert.fail(`timed out: ${what}`); };
/** A run that makes its root in `dir` and stays; -> {child, root}. */
async function run(t, dir) {
	const child = spawn(process.execPath, ["--input-type=module", "-e", `const m = await import(${mod}); console.log(m.makeTestRoot(${JSON.stringify(dir)})); setInterval(() => {}, 1e6);`], { stdio: ["ignore", "pipe", "inherit"] });
	t.after(() => child.kill("SIGKILL"));
	let out = ""; child.stdout.on("data", d => { out += d; }); await until(() => out.includes("\n"), "the root");
	return { child, root: out.trim() };
}

test("a killed run's root and its tmux server go at the next start; a live run's root stays", { skip: !hasTmux && "no tmux" }, async t => {
	const dir = mkdtempSync(join(tmpdir(), "r-")), dead = await run(t, dir), live = await run(t, dir);
	mkdirSync(join(dead.root, "x-1")); const sock = join(dead.root, "x-1", "s");
	const tmux = (...a) => spawnSync("tmux", ["-S", sock, "-f", "/dev/null", ...a], { encoding: "utf8" }).stdout.trim();
	tmux("new-session", "-d", "sleep 600"); const server = Number(tmux("display-message", "-p", "#{pid}")); assert.ok(alive(server));
	dead.child.kill("SIGKILL"); await until(() => dead.child.signalCode, "the kill"); assert.ok(existsSync(dead.root), "a killed run leaves its root");
	const root = makeTestRoot(dir);
	await until(() => !alive(server), "its tmux server stops");
	assert.equal(existsSync(dead.root), false); assert.ok(existsSync(live.root)); assert.ok(existsSync(root));
});

test("a root whose server cannot be stopped stays; other names in pt are not touched", () => {
	const pt = mkdtempSync(join(tmpdir(), "p-"));
	for (const n of ["111-aaaaaa", "222-bbbbbb", "notes"]) mkdirSync(join(pt, n));
	assert.deepEqual(sweepTestRoots(pt, { alive: () => false, stop: r => !r.endsWith("/222-bbbbbb") }), ["111-aaaaaa"]);
	assert.deepEqual(readdirSync(pt).sort(), ["222-bbbbbb", "notes"]);
});

test("a run inside a root makes no second one", () => {
	assert.ok(inTestRoot("/tmp/pt/12-abcdef")); assert.ok(inTestRoot("/tmp/pt/12-abcdef/t-xyz")); assert.ok(!inTestRoot("/tmp/pt")); assert.ok(!inTestRoot("/tmp/other"));
});

// 2026-12-26: under a full run on macOS the tests' terminal sockets had 104 to 113 characters; 21 tests failed on GitHub.
test("the Mac's long per-user temp folder is not used for roots: the longest terminal socket a test makes fits in 103", () => {
	assert.equal(rootBase("/var/folders/mj/s5jdkc9n7zx_thl1pzrl8tsc0000gn/T"), "/tmp"); assert.equal(rootBase("/private/var/folders/a/b/T"), "/tmp"); assert.equal(rootBase("/tmp/tt-1"), "/tmp/tt-1");
	assert.ok(`/private${rootBase("/var/folders/a/b/T")}/pt/12345-abcdef/t-abcdef/phi-sidebar-groups-abcdef/.phi/term.sock`.length <= 103);
});

test("a file run by hand gets its own root, gone at exit; its default terminal socket fits; agy is off", () => {
	// Outside any root, as in a plain shell. A longer temp folder than the Mac's own (49 characters) proves nothing, so count from it.
	const tmp = mkdtempSync("/tmp/tt-");
	try {
		const env = { ...process.env, HOME: userInfo().homedir, TMPDIR: tmp };
		for (const k of ["PI_CODING_AGENT_DIR", "PHI_HOME", "NODE_TEST_CONTEXT", "PHI_AGY"]) delete env[k];
		const r = spawnSync(process.execPath, ["--import", hermetic, "-e", "console.log(JSON.stringify([require('os').tmpdir(), process.env.PHI_HOME, process.env.PHI_AGY]))"], { env, encoding: "utf8" });
		assert.equal(r.status, 0, r.stderr); const [own, phi, agy] = JSON.parse(r.stdout);
		assert.match(own, /^\/tmp\/tt-\w+\/pt\/\d+-\w{6}$/); assert.equal(agy, "");
		assert.deepEqual(readdirSync(join(tmp, "pt")), []);
		const kept = spawnSync(process.execPath, ["--import", hermetic, "-e", "console.log(process.env.PHI_AGY)"], { env: { ...env, PHI_AGY: "/x/agy" }, encoding: "utf8" });
		assert.equal(kept.stdout.trim(), "/x/agy", "a test's own stand-in stays");
		// Under the runner a file's folder is t-xxxxxx inside the root: 9 more. 49 = the Mac's per-user temp folder with its slash.
		const longest = 49 + `${phi}/term.sock`.length - `${tmp}/`.length + "t-xxxxxx/".length;
		assert.ok(longest <= 95, `the default terminal socket has ${longest} characters`);
	} finally { rmSync(tmp, { recursive: true, force: true }); }
});

test("the runner gives every file one root and removes it at the end", () => {
	const tmp = realpathSync(mkdtempSync("/tmp/tt-"));
	try {
		mkdirSync(join(tmp, "w")); writeFileSync(join(tmp, "w/a.test.mjs"), `import { appendFileSync } from "node:fs"; import { tmpdir } from "node:os"; import test from "node:test"; test("a", () => appendFileSync(${JSON.stringify(join(tmp, "seen"))}, tmpdir() + "\\n"));`);
		const env = { ...process.env, HOME: userInfo().homedir, TMPDIR: tmp }; delete env.NODE_TEST_CONTEXT;
		const runner = JSON.stringify(new URL("../../scripts/test-run.mjs", import.meta.url).href);
		const r = spawnSync(process.execPath, ["--input-type=module", "-e", `const { runFiles } = await import(${runner}); const r = await runFiles(["a.test.mjs"], { cwd: ${JSON.stringify(join(tmp, "w"))}, log: ${JSON.stringify(join(tmp, "log"))}, freeMb: () => Infinity }); process.exit(r.ok ? 0 : 1);`], { env, encoding: "utf8" });
		assert.equal(r.status, 0, r.stdout + r.stderr);
		assert.match(spawnSync("cat", [join(tmp, "seen")], { encoding: "utf8" }).stdout, /\/pt\/\d+-\w{6}\/t-\w{6}\n$/);
		assert.deepEqual(readdirSync(join(tmp, "pt")), []);
	} finally { rmSync(tmp, { recursive: true, force: true }); }
});
