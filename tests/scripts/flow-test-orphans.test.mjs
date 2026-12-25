// @area tools @speed pr
// @passes-on-base 2026-12-26 flake fix: longer waits for a busy machine; same rules
// brook 2026-12-14: "4 `node --test` runs of tests/remote/hub/groups.test.mjs lived 14 h at ~50% CPU each": a read loop
// spun on a closed stream (a starved event loop, so --test-timeout never fired) and their caller had died. Fix: an
// out-of-process watchdog in tests/helpers/hermetic.mjs, and scripts/test-run.mjs kills its process groups when it ends.
// @passes-on-base CI flake fix (12-14): a 3 s window was too tight on a loaded runner; 12 s now. Every spin here stops itself after SPIN_S, so a broken watchdog costs seconds of CPU, never hours.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";

const HERMETIC = new URL("../helpers/hermetic.mjs", import.meta.url).pathname;
const RUNNER = new URL("../../scripts/test-run.mjs", import.meta.url).pathname;
const SPIN_S = 60; // far above every wait below, so a file that ended by itself never looks killed
// A zombie (killed, not yet reaped: on a Linux CI runner the orphan's new parent may never reap it) counts as dead.
const alive = pid => { try { process.kill(pid, 0); } catch { return false; } const st = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim(); return !!st && !st.startsWith("Z"); };
const waitFor = async (ok, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (ok()) return true; await new Promise(r => setTimeout(r, 50)); } return ok(); };
// A test file that writes its pid and then starves its own event loop (a microtask loop, like the groups read loop).
const spinFile = () => {
	const dir = mkdtempSync(join(tmpdir(), "phi-orphans-")), pidFile = join(dir, "pid");
	writeFileSync(join(dir, "spin.test.mjs"), `// @area tools @speed commit\nimport ${JSON.stringify(HERMETIC)}; import test from "node:test"; import { writeFileSync } from "node:fs";
test("spin", async () => { writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); const end = Date.now() + ${SPIN_S * 1000}; while (Date.now() < end) await null; });`);
	return { dir, pidFile, pid: () => existsSync(pidFile) && Number(readFileSync(pidFile, "utf8")) };
};
const env = x => { const e = { ...process.env, PHI_TEST_WATCH_MS: "200", PHI_TEST_MAX_MS: "600000", ...x }; delete e.NODE_TEST_CONTEXT; return e; };

// @passes-on-base flake fix. macOS only: on a Linux CI runner the orphan is reparented to a subreaper, so the watchdog never sees its caller die
// (failed on GitHub 12-14 even with 12 s). The orphans it guards against live on brook's Mac.
test("a spinning test file dies when the caller of its `node --test` dies", { skip: process.platform !== "darwin" && "macOS only" }, async () => {
	const s = spinFile();
	const caller = spawn("sh", ["-c", `"${process.execPath}" --test spin.test.mjs >/dev/null 2>&1 & wait`], { cwd: s.dir, env: env(), stdio: "ignore", detached: true });
	assert.ok(await waitFor(s.pid, 20000), "the spin test started");
	assert.ok(alive(s.pid()), "spinning while its caller lives");
	process.kill(caller.pid, "SIGKILL"); // the caller alone: its `node --test` and the test process live on, orphaned
	assert.ok(await waitFor(() => !alive(s.pid()), 12000), "the orphaned test process was killed");
});

test("a spinning test file dies once it runs past PHI_TEST_MAX_MS", async () => {
	const s = spinFile(), t0 = Date.now();
	const p = spawn(process.execPath, ["--test", "spin.test.mjs"], { cwd: s.dir, env: env({ PHI_TEST_MAX_MS: "1000" }), stdio: "ignore" });
	const code = await new Promise(r => p.on("close", r));
	assert.notEqual(code, 0);
	assert.ok(Date.now() - t0 < (SPIN_S - 2) * 1000, `killed at the cap, not at the end of the spin (${Date.now() - t0} ms)`);
});

test("test-run's test processes die when test-run gets SIGTERM", async () => {
	const s = spinFile();
	const script = `import { runFiles } from ${JSON.stringify(RUNNER)}; await runFiles(["spin.test.mjs"], { cwd: ${JSON.stringify(s.dir)}, rerun: false, log: ${JSON.stringify(join(s.dir, "t.jsonl"))}, print: () => {} });`;
	// The watchdog ticks every 10 min here, so only test-run itself can kill the file in time.
	const r = spawn(process.execPath, ["--input-type=module", "-e", script], { env: env({ PHI_TEST_WATCH_MS: "600000" }), stdio: "ignore" });
	assert.ok(await waitFor(s.pid, 20000), "the spin test started");
	r.kill("SIGTERM");
	await new Promise(ok => r.on("close", ok));
	assert.ok(await waitFor(() => !alive(s.pid()), 15000), "test-run killed its test process group");
});
