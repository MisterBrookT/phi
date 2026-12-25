// @area relay/pins @speed commit
// brook 2026-12-25 (milestone 2, "merge to live in 3 min"; proof = median of real merges until idle sessions run the new
// code, from the log). Rule: the watch after a flip logs once when every alive Pi loads from the new release, timed from
// the run files' loadedAt, and records {sha, merged, live, allOn, n} (last 20); one that never moves is named and allOn is
// null; --status gives the median of allOn - merged, red over 180 s. The watch's rollback rules do not change.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { watch } from "../../scripts/release-watch.mjs";

async function hub(t) {
	const s = createServer((req, res) => {
		if (req.url === "/api/sessions") { res.writeHead(200, { "content-type": "application/json" }); return res.end("[]"); }
		res.writeHead(200, { "content-type": "text/html" }); res.end("<html></html>");
	});
	await new Promise(ok => s.listen(0, "127.0.0.1", ok));
	t.after(() => s.close());
	return { base: `http://127.0.0.1:${s.address().port}`, token: "t" };
}
function setup(t) {
	const h = mkdtempSync(join(tmpdir(), "phi-m2s-"));
	t.after(() => rmSync(h, { recursive: true, force: true }));
	for (const r of ["a", "b"]) mkdirSync(join(h, "releases", r), { recursive: true });
	const run = join(h, "run"); mkdirSync(run);
	const proc = (pid, root, loadedAt) => writeFileSync(join(run, `${pid}.json`), JSON.stringify({ pid, sessionId: `s${pid}`, root: join(h, "releases", root), loadedAt }));
	return { h, a: join(h, "releases/a"), b: join(h, "releases/b"), run, proc };
}
const fast = () => { let t = 0; return { watchMs: 30_000, everyMs: 1000, missingMs: 0, now: () => t, sleep: ms => { t += ms; return new Promise(r => setImmediate(r)); } }; };
async function logged(fn) {
	const lines = [], orig = console.log; console.log = m => lines.push(String(m));
	try { return { out: await fn(), lines }; } finally { console.log = orig; }
}

test("all alive sessions on the release: one line and one row timed from loadedAt; a dead pid does not count", async t => {
	const { h, a, b, run, proc } = setup(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b);
	proc(11, "b", 100_000); proc(12, "b", 160_000); proc(99, "a", 1); // 99 is dead
	const { out, lines } = await logged(async () => watch({ phiHome: h, release: b, previous: a, before: [], hub: await hub(t), runDir: run, isAlive: p => p !== 99, merged: 10_000, live: 70_000, ...fast() }));
	assert.equal(out, "ok");
	const hit = lines.filter(l => l.includes("merge to all"));
	assert.deepEqual(hit, ["[release-watch] b: merge to all 2 sessions on it in 150 s (live after 60 s, last reload 90 s after the flip)"]);
	const { kvGet } = await import("../../plugins/core/phidb.ts");
	assert.deepEqual(kvGet("release-merge-to-sessions", [], h), [{ sha: "b", merged: 10_000, live: 70_000, allOn: 160_000, n: 2 }]);
});

test("a session that never moves is named and the row has allOn null", async t => {
	const { h, a, b, run, proc } = setup(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b);
	proc(11, "b", 100_000); proc(12, "a", 5);
	const { lines } = await logged(async () => watch({ phiHome: h, release: b, previous: a, before: [], hub: await hub(t), runDir: run, isAlive: () => true, merged: 10_000, live: 70_000, ...fast() }));
	assert.ok(lines.some(l => l.includes(`not all sessions on it`) && l.includes(`12 on ${a}`)), lines.join("\n"));
	const { kvGet } = await import("../../plugins/core/phidb.ts");
	assert.deepEqual(kvGet("release-merge-to-sessions", [], h), [{ sha: "b", merged: 10_000, live: 70_000, allOn: null, n: 2 }]);
});

test("the median of the last 20 merge-to-sessions times, null rows as over, is red over 180 s", async t => {
	const { h } = setup(t);
	const { kvSet } = await import("../../plugins/core/phidb.ts");
	const { mergeToSessionsMedian } = await import("../../scripts/release-status.ts");
	const row = s => ({ sha: "x", merged: 0, live: 0, allOn: s === null ? null : s * 1000, n: 1 });
	kvSet("release-merge-to-sessions", [100, 120, 400].map(row), h);
	assert.deepEqual(mergeToSessionsMedian(h), { n: 3, median: 120_000, red: false });
	kvSet("release-merge-to-sessions", [100, 200, null, null].map(row), h);
	assert.deepEqual(mergeToSessionsMedian(h), { n: 4, median: null, red: true });
	kvSet("release-merge-to-sessions", [...Array(20).fill(500), 100, 100].map(row), h);
	assert.equal(mergeToSessionsMedian(h).red, true);
});

// phi-personal 12-25: pi-x's update writes the same row as kv pix-merge-to-sessions; --status shows both medians.
test("--status prints phi's and pi-x's medians", async t => {
	const { h } = setup(t);
	const { kvSet } = await import("../../plugins/core/phidb.ts");
	kvSet("release-merge-to-sessions", [{ sha: "a", merged: 0, live: 0, allOn: 117_000, n: 19 }], h);
	kvSet("pix-merge-to-sessions", [{ sha: "p", merged: 0, live: 0, allOn: 200_000, n: 19 }], h);
	const { spawnSync } = await import("node:child_process");
	const r = spawnSync(process.execPath, [new URL("../../scripts/release.mjs", import.meta.url).pathname, "--status"], { env: { ...process.env, PHI_RELEASE_HOME: h }, encoding: "utf8" });
	assert.match(r.stdout, /phi merge to all sessions: median 117 s over the last 1 releases\n/);
	assert.match(r.stdout, /pi-x merge to all sessions: median 200 s over the last 1 releases \(red: over 180 s\)/);
});
