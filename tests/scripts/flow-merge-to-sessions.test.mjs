// @area relay/pins @speed commit
// @passes-on-base 2026-12-27: only the stand-in for when a process started is new; what is counted and logged is unchanged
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
const fast = () => { let t = 0; return { starts: () => new Map(), watchMs: 30_000, everyMs: 1000, missingMs: 0, now: () => t, sleep: ms => { t += ms; return new Promise(r => setImmediate(r)); } }; };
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

// 2026-12-26 (d697443e4804): all 17 sessions were on it 97 s after the merge, but one background worker still ran its task
// on the old release, so the row said "not all".
test("a one-shot worker on the old release does not count", async t => {
	const { h, a, b, run, proc } = setup(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b);
	proc(11, "b", 100_000);
	writeFileSync(join(run, "12.json"), JSON.stringify({ pid: 12, sessionId: "w", root: a, loadedAt: 5, oneShot: true }));
	await logged(async () => watch({ phiHome: h, release: b, previous: a, before: [], hub: await hub(t), runDir: run, isAlive: () => true, merged: 10_000, live: 70_000, ...fast() }));
	const { kvGet } = await import("../../plugins/core/phidb.ts");
	assert.deepEqual(kvGet("release-merge-to-sessions", [], h), [{ sha: "b", merged: 10_000, live: 70_000, allOn: 100_000, n: 1 }]);
});

// 2026-12-28: a Pi in VS Code made every release "not all on it", though nothing of ours reloads it. Rule: only a Pi that is a
// pane of Phi's tmux server counts; when tmux does not answer, every Pi counts.
for (const [what, panes, row] of [["is not waited for", new Set([11, 77]), { allOn: 100_000, n: 1 }], ["counts when tmux does not answer", undefined, { allOn: null, n: 2 }]]) test(`a Pi outside Phi's tmux server ${what}`, async t => {
	const { h, a, b, run, proc } = setup(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b);
	proc(11, "b", 100_000); proc(12, "a", 5);
	await logged(async () => watch({ phiHome: h, release: b, previous: a, before: [], hub: await hub(t), runDir: run, isAlive: () => true, panes: () => panes, merged: 10_000, live: 70_000, ...fast() }));
	const { kvGet } = await import("../../plugins/core/phidb.ts");
	assert.deepEqual(kvGet("release-merge-to-sessions", [], h), [{ sha: "b", merged: 10_000, live: 70_000, ...row }]);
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
