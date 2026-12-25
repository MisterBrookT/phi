// @area tools @speed commit
// brook 2026-12-26 (via tools): the nightly suite runs on GitHub. Its artifact nightly.json has one shape for phi and pi-x;
// red = a new break, or a problem that names no file; a quarantined file that passes a rerun alone is known, not red.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nightResult } from "../../scripts/nightly-github.mjs";

const f = n => `tests/${n}.test.mjs`;
const night = o => nightResult({ sha: "s", at: "t", quarantined: [{ file: f("q"), at: "2026-12-17", why: "w" }], failsAlone: file => file !== f("q"), ...o });
const last = o => ({ ok: false, files: 2, failed: [], flaky: [], problems: [], ...o });

test("green: says how many files ran", async () => {
	assert.deepEqual(await night({ last: last({ ok: true }) }), { sha: "s", at: "t", ok: true, files: 2, breaks: [], flaky: [], known: [], problem: "" });
});

test("a new break is red; a quarantined file that passes alone and a flaky one are not", async () => {
	const red = await night({ last: last({ failed: [f("a"), f("q")], flaky: [f("c")], problems: [`failed: ${f("a")}: x`, `failed: ${f("q")}: x`] }) });
	assert.deepEqual([red.ok, red.breaks, red.flaky, red.known, red.problem], [false, [f("a")], [f("c")], [{ file: f("q"), at: "2026-12-17" }], ""]);
	const known = await night({ last: last({ failed: [f("q")], problems: [`failed: ${f("q")}: x`] }) });
	assert.deepEqual([known.ok, known.breaks], [true, []]);
	const flakyInQuarantine = await night({ last: last({ ok: true, flaky: [f("q")] }) });
	assert.deepEqual([flakyInQuarantine.ok, flakyInQuarantine.known], [true, [{ file: f("q"), at: "2026-12-17" }]]);
});

test("red without a broken file says why: coverage, a killed suite, or no result at all", async () => {
	const cov = await night({ last: last({ problems: ["coverage 60% is under the floor 70%"] }) });
	assert.deepEqual([cov.ok, cov.problem], [false, "coverage 60% is under the floor 70%"]);
	const killed = await night({ last: { ok: false, flaky: [], problems: ["the suite was killed: no test result for 900 s"] } });
	assert.deepEqual([killed.ok, killed.problem], [false, "the suite was killed: no test result for 900 s"]);
	const none = await night({ last: undefined });
	assert.deepEqual([none.ok, none.files, none.problem], [false, 0, "the suite ended without a result"]);
	assert.equal((await night({ last: last() })).ok, false);
});

// 2026-12-26: the first night on main had 20 failures and nightly.json named none.
test("the ratchet's result names the files that failed", async () => {
	const dir = mkdtempSync(join(tmpdir(), "nr-")), out = join(dir, "last.json"); mkdirSync(join(dir, "v8"));
	writeFileSync(join(dir, "junit.xml"), `<testsuites><testcase name="x" file="${f("a")}"/><testcase name="y" file="${f("b")}"><failure message="boom"/></testcase></testsuites>`);
	spawnSync(process.execPath, ["scripts/ratchet.mjs", "--from", dir, "--out", out], { cwd: join(import.meta.dirname, "../.."), stdio: "ignore", timeout: 60_000 });
	const r = await night({ last: JSON.parse(readFileSync(out, "utf8")) });
	assert.deepEqual([r.files, r.breaks], [2, [f("b")]]);
});
