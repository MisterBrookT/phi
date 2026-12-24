// @area tools @speed commit
// brook 2026-12-19 (perf-bench): scripts/perf.mjs --append writes one JSON line a night to the perf history (60 days kept)
// and prints the verdict lines; a fixture history of 4 nights turns a slower night red.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { piPart, record, startupCpuMs, timeKey } from "../../scripts/perf.mjs";

test("record appends tonight, trims rows older than 60 days, and reports red against the fixture history", () => {
	const file = join(mkdtempSync(join(tmpdir(), "phi-perf-")), "perf.jsonl"), now = Date.parse("2026-12-19T04:00:00Z");
	const rows = [{ at: "2026-09-01T04:00:00Z", metrics: { "hub.startMs": 1 } }, ...[15, 16, 17, 18].map(d => ({ at: `2026-12-${d}T04:00:00Z`, metrics: { "hub.startMs": 40, "pi.phiStartMs": 6000 } }))];
	writeFileSync(file, rows.map(r => JSON.stringify(r) + "\n").join(""));
	const lines = record({ at: "2026-12-19T04:00:00Z", metrics: { "hub.startMs": 60, "pi.phiStartMs": 6100 }, notes: [] }, file, now);
	assert.deepEqual(lines, ["red: perf: hub.startMs 60 vs 7d median 40 (+50%)", "perf: 2/2 metrics measured, 1 red"]);
	const kept = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
	assert.deepEqual(kept.map(r => r.at.slice(5, 10)), ["12-15", "12-16", "12-17", "12-18", "12-19"]);
});

test("Pi startup records wall and CPU samples without adding runs or changing median metrics", async () => {
	const calls = [], samples = {};
	const metrics = await piPart(samples, { runs: 2, run: async (pi, args, options) => {
		calls.push({ pi, args, options });
		return { wallMs: calls.length * 10, cpuMs: calls.length * 2 };
	} });
	assert.deepEqual(calls.map(c => c.args), Array.from({ length: 2 }, () => [["--version"], ["--no-extensions", "--list-models", "openai-codex"], ["--list-models", "openai-codex"]]).flat());
	assert.ok(calls.every(c => c.options.timeout === 60_000 && c.options.cwd !== process.cwd() && c.options.env.HOME === process.env.HOME));
	assert.equal(existsSync(calls[0].options.cwd), false, "the disposable cwd is removed");
	assert.deepEqual(metrics, { "pi.versionMs": 25, "pi.naiveStartMs": 35, "pi.phiStartMs": 45 });
	assert.deepEqual(samples["pi.phiStartMs"], [{ wallMs: 30, cpuMs: 6 }, { wallMs: 60, cpuMs: 12 }]);
	assert.equal(startupCpuMs("real 2.00\nuser 0.12\nsys 0.04\n"), 160);
	assert.equal(startupCpuMs("real 2.00\nuser 0.12\n"), null);
});

// 2026-12-25: the nightly's "no echo in 5 s" with the z on screen: the key went out before the page listened for it.
test("the typing probe presses the key only after the page is listening", async () => {
	let listening = false, sawKey = false;
	const page = {
		evaluate: async what => { await new Promise(r => setTimeout(r, 20)); if (String(what).includes("__keyProbe")) listening = true; return 42; },
		keyboard: { press: async () => { sawKey = listening; } },
	};
	assert.equal(await timeKey(page, () => true), 42);
	assert.ok(sawKey, "the key went out before the listener was ready");
});
