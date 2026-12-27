// @area relay/pins @speed commit
// @passes-on-base guard: the watch does not change; every Pi now has a run file, and one without remote must still not count as missing.
// brook 2026-12-12: "a release must never break my running sessions again." Rule: for 10 minutes after a release goes
// live, every 30 s, the phi hub answers, the page loads, and every session registered just before the flip is back
// within 2 min (brook 12-14: the old "at most 1 dropped" missed a single lost session; a session whose pid is gone
// exited on its own and does not count). A failure flips ~/.phi/live
// back to the previous release, holds the bad one (--follow waits for a newer commit), logs it, and notes it in
// phi.db kv release-rolled-back. 2026-12-25: the notice used to be a 4u item, which 4u refused 57 times; the tests passed a
// stand-in, so they now read the real row.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readlinkSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { shouldSkip } from "../../scripts/release.mjs";
import { checkOnce, watch } from "../../scripts/release-watch.mjs";

/** Made-up pids all run; when they started is not known. */
const all = { alive: () => true, starts: () => new Map() };
/** A test phi hub on a spare port: /api/sessions lists `ids()`, / is the page (unless `page` is false). */
async function hub(t, ids, { page = true } = {}) {
	const s = createServer((req, res) => {
		if (req.url === "/api/sessions") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(ids().map(id => (typeof id === "string" ? { id } : id)))); }
		if (req.url === "/" && page) { res.writeHead(200, { "content-type": "text/html" }); return res.end("<!doctype html><html><body>phi</body></html>"); }
		res.writeHead(404); res.end();
	});
	await new Promise(ok => s.listen(0, "127.0.0.1", ok));
	t.after(() => s.close());
	return { base: `http://127.0.0.1:${s.address().port}`, token: "t" };
}
/** A temp PHI_HOME with releases a (previous) and b (just went live). */
function home(t) {
	const h = mkdtempSync(join(tmpdir(), "phi-watch-"));
	t.after(() => rmSync(h, { recursive: true, force: true }));
	for (const r of ["a", "b"]) mkdirSync(join(h, "releases", r), { recursive: true });
	return { h, a: join(h, "releases/a"), b: join(h, "releases/b") };
}
// brook 2026-12-15 (code audit): "finish the code audit ... land the top 3 low-risk findings"; this file took 6.6 s of
// the 10 s commit budget waiting out a real 3 s window. Rule: the watch runs on a fake clock (each sleep advances it), so
// a window of 30 checks costs no wall time and a slow runner still gets every check in.
/** Fresh options per watch: a fake clock that each sleep moves forward. */
const fast = () => { let t = 0; return { watchMs: 30_000, everyMs: 1000, missingMs: 0, now: () => t, sleep: ms => { t += ms; return new Promise(r => setImmediate(r)); } }; };
const before = [{ id: "s1", pid: 11 }, { id: "s2", pid: 12 }, { id: "s3", pid: 13 }, { id: "s4", pid: 14 }];

test("a live flip that drops sessions is rolled back, held, and noted until a later release holds up", async t => {
	const { h, a, b } = home(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b); flip(join(h, "live.previous"), a);
	const out = await watch({ phiHome: h, release: b, previous: a, before, hub: await hub(t, () => ["s1", "s2"]), isAlive: () => true, ...fast() });
	assert.equal(out, "rolled back");
	assert.equal(readlinkSync(join(h, "live")), a);
	assert.throws(() => readlinkSync(join(h, "live.previous")), "b is no rollback target");
	const { kvGet } = await import("../../plugins/core/phidb.ts");
	const { at, ...row } = kvGet("release-rolled-back", null, h);
	assert.deepEqual(row, { release: "b", to: "a", why: "2 of 4 sessions not back within 0 min (s3, s4)" });
	assert.ok(Date.now() - at < 60_000);
	assert.equal(shouldSkip({ sha: "b", live: "a", failed: "", follow: true, held: kvGet("release-held", "", h) }), "was rolled back; waiting for a new commit");
	assert.equal(shouldSkip({ sha: "c", live: "a", failed: "", follow: true, held: kvGet("release-held", "", h) }), "", "a newer commit goes ahead");
	const c = join(h, "releases/c"); mkdirSync(c); flip(join(h, "live"), c);
	assert.equal(await watch({ phiHome: h, release: c, previous: a, before, hub: await hub(t, () => ["s1", "s2", "s3", "s4"]), isAlive: () => true, ...fast() }), "ok");
	assert.equal(kvGet("release-rolled-back", null, h), "", "a later release that held up clears it");
});

// 2026-12-25 (phi alone): a release rolled back by hand in a test, then put live again by hand, held up for 10 min and stayed
// marked bad and held until the next release went live. Rule: a release that holds up is cleared at once.
test("a rolled-back release that is put live again and holds up is no longer bad or held", async t => {
	const { h, a, b } = home(t);
	const { flip } = await import("../../scripts/release.mjs");
	const { kvGet, kvSet } = await import("../../plugins/core/phidb.ts");
	kvSet("release-bad", ["b", "x"], h); kvSet("release-held", "b", h);
	flip(join(h, "live"), b);
	assert.equal(await watch({ phiHome: h, release: b, previous: a, before, hub: await hub(t, () => ["s1", "s2", "s3", "s4"]), isAlive: () => true, ...fast() }), "ok");
	assert.deepEqual([kvGet("release-bad", [], h), kvGet("release-held", "", h)], [["x"], ""]);
	assert.equal(shouldSkip({ sha: "b", live: "a", failed: "", follow: true, held: kvGet("release-held", "", h) }), "");
});

test("a healthy release stays live; sessions that exited on their own do not roll back", async t => {
	const { h, a, b } = home(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b);
	// s3 and s4 exited on their own (pid gone).
	const out = await watch({ phiHome: h, release: b, previous: a, before, hub: await hub(t, () => ["s1", "s2"]), isAlive: pid => pid < 13, ...fast() });
	assert.equal(out, "ok");
	assert.equal(readlinkSync(join(h, "live")), b);
});

// brook 2026-12-12: the watch rolled back a healthy release on one slow hub answer (busy with the relay deploy).
// Rule: a failure counts only when it holds for STRIKES checks in a row; one blip followed by a pass stays live.
test("one failed check followed by a good one does not roll back", async t => {
	const { h, a, b } = home(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b);
	let n = 0; // the 1st answer lists only s1 (a blip: 3 of 4 gone), every later one all four
	const out = await watch({ phiHome: h, release: b, previous: a, before, hub: await hub(t, () => (n++ === 0 ? ["s1"] : ["s1", "s2", "s3", "s4"])), isAlive: () => true, ...fast() });
	assert.equal(out, "ok");
	assert.equal(readlinkSync(join(h, "live")), b);
});

test("the hub down or the page missing fails the check", async t => {
	assert.match(await checkOnce({ hub: { base: "http://127.0.0.1:9", token: "" }, before }), /hub does not answer/);
	assert.match(await checkOnce({ hub: await hub(t, () => ["s1", "s2", "s3", "s4"], { page: false }), before, isAlive: () => true }), /page does not load/);
	assert.equal(await checkOnce({ hub: await hub(t, () => ["s1", "s2", "s3", "s4"]), before, isAlive: () => true }), "");
});

// brook 2026-12-13: "the next release goes live" — release.mjs stopped at its top-level `await import("./release-watch.mjs")`
// ("unsettled top-level await") because release-watch.mjs imported release.mjs back. Rule: release-watch.mjs never imports
// release.mjs statically.
test("release-watch.mjs does not statically import release.mjs", async () => {
	const { readFileSync } = await import("node:fs");
	const src = readFileSync(new URL("../../scripts/release-watch.mjs", import.meta.url), "utf8");
	assert.doesNotMatch(src, /^import .* from "\.\/release\.mjs"/m);
});

// brook 2026-12-14 (sessions vanish on the iPad): one session that never came back after a flip was allowed (MAX_DROP 1).
// Rule: a session registered before the flip that is missing for 2 min fails the check; one that reloads (gone for
// seconds, then back) does not.
test("a session missing for 2 min fails the check; one back sooner does not", async () => {
	const { checkOnce } = await import("../../scripts/release-watch.mjs");
	let ids = ["s1", "s2", "s3"];
		const s = createServer((req, res) => { if (req.url === "/api/sessions") { res.writeHead(200); return res.end(JSON.stringify(ids.map(id => ({ id })))); } res.writeHead(200); res.end("<html></html>"); });
	await new Promise(ok => s.listen(0, "127.0.0.1", ok));
	try {
		const hubAt = { base: `http://127.0.0.1:${s.address().port}`, token: "" }, missing = new Map(), b4 = [{ id: "s1" }, { id: "s2" }, { id: "s3" }];
		const at = min => ({ hub: hubAt, before: b4, missing, isAlive: () => true, now: min * 60_000 });
		assert.equal(await checkOnce(at(0)), "");
		ids = ["s1"]; // s2 and s3 reload
		assert.equal(await checkOnce(at(1)), "", "missing for less than 2 min");
		ids = ["s1", "s2"]; // s2 is back, s3 is not
		assert.equal(await checkOnce(at(2.5)), "", "s3 missing 1.5 min");
		assert.match(await checkOnce(at(3)), /1 of 3 sessions not back within 2 min \(s3\)/);
		assert.equal(missing.has("s2"), false, "a session back is forgotten");
	} finally { s.close(); }
});

// brook 2026-12-14: two releases rolled back on "the phi hub does not answer (timeout)" at load 30-36 on 10 cores.
// Rule: while the machine is overloaded the watch does not judge (no strike, no rollback) and its window grows; a hub
// timeout under load is a hold, not a bad release.
test("under high load the watch does not judge: a hub timeout is a hold, not a rollback", async t => {
	const { h, a, b } = home(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b);
	const logs = [];
	const orig = console.log; console.log = m => logs.push(m); t.after(() => { console.log = orig; });
	const down = { base: "http://127.0.0.1:9", token: "" };
	const out = await watch({ phiHome: h, release: b, previous: a, before, hub: down, isAlive: () => true, busy: () => "load 40.0 over 2 x 10 CPUs", ...fast(), watchMs: 2000, maxMs: 4000 });
	assert.equal(out, "ok");
	assert.equal(readlinkSync(join(h, "live")), b, "not rolled back");
	assert.ok(logs.some(l => /not judging: load 40/.test(l)), logs.join("\n"));
	// The same hub down with the load fine is a rollback.
	assert.equal(await watch({ phiHome: h, release: b, previous: a, before, hub: down, isAlive: () => true, ...fast() }), "rolled back");
});

// brook 2026-12-14 19:41: 491be5cd was rolled back for "1 of 11 sessions not back within 2 min (01a273bd)". No session was
// lost: `tool` (01a273bd-d2de, pid 40806) has no session file, so each reload gives it a new session id in the same
// process (19:38 -> 01a27458-aced), and the watch matched by id only. It named 01a273bd, also the prefix of `ml`
// (01a273bd-d291), which made `ml` look lost. Rule: a session is back when its id or its pid reports again; a
// failure names each session in full with its name.
test("a session that reloads under a new id in the same process is back", async t => {
	const { writeFileSync } = await import("node:fs");
	const runDir = mkdtempSync(join(tmpdir(), "phi-watch-run-"));
	t.after(() => rmSync(runDir, { recursive: true, force: true }));
	const pidFile = (pid, sessionId) => writeFileSync(join(runDir, `${pid}.json`), JSON.stringify({ pid, sessionId }));
	const ml = "01a273bd-d291-7552-8651-b7247d024758", tool = "01a273bd-d2de-7160-835d-09d7ea4d962b", toolNew = "01a27458-aced-75c1-8e06-6818d30c9f30";
	let ids = [{ id: ml, name: "ml" }, { id: tool, name: "tool" }];
	const { sessionsSnapshot } = await import("../../scripts/release-watch.mjs");
	const hubAt = await hub(t, () => ids);
	pidFile(40785, ml); pidFile(40806, tool);
	const b4 = await sessionsSnapshot(hubAt, runDir, all);
	assert.deepEqual(b4, [{ id: ml, name: "ml", pid: 40785 }, { id: tool, name: "tool", pid: 40806 }]);
	const missing = new Map(), at = min => ({ hub: hubAt, before: b4, runDir, missing, isAlive: all.alive, starts: all.starts, now: min * 60_000, missingMs: 2 * 60_000 });
	// tool reloads: same pid, a new session id (its pid file is rewritten on connect).
	ids = [{ id: ml, name: "ml" }, { id: toolNew, name: "tools" }]; pidFile(40806, toolNew);
	assert.equal(await checkOnce(at(0)), "");
	assert.equal(await checkOnce(at(3)), "", "same pid under a new id is back");
	// A session really gone (pid alive, nothing reports for it) is named in full, with its name.
	ids = [{ id: toolNew, name: "tools" }];
	assert.equal(await checkOnce(at(4)), "");
	assert.equal(await checkOnce(at(6)), `1 of 2 sessions not back within 2 min (ml ${ml})`);
});

// tools 2026-12-25: every Pi now has a run file, also one without remote. The watch counts only sessions the hub listed before
// the flip, so such a Pi never counts as one that failed to come back (that would roll a good release back).
test("a pi with a run file but no remote is never counted as missing", async t => {
	const { writeFileSync } = await import("node:fs"), { sessionsSnapshot } = await import("../../scripts/release-watch.mjs");
	const runDir = mkdtempSync(join(tmpdir(), "phi-watch-noremote-")); t.after(() => rmSync(runDir, { recursive: true, force: true }));
	writeFileSync(join(runDir, "11.json"), JSON.stringify({ pid: 11, sessionId: "listed" }));
	writeFileSync(join(runDir, "12.json"), JSON.stringify({ pid: 12, sessionId: "no-remote" }));
	const at = await hub(t, () => [{ id: "listed" }]), before = await sessionsSnapshot(at, runDir, all), missing = new Map();
	assert.deepEqual(before, [{ id: "listed", pid: 11 }]);
	for (const min of [0, 10]) assert.equal(await checkOnce({ hub: at, before, runDir, missing, isAlive: all.alive, starts: all.starts, now: min * 60_000 }), "");
});

// 2026-12-27: run files of crashed Pis are now ignored, then deleted. The hub still lists such a session until it restarts, and a release restarts
// it. Rule: a session whose Pi was gone before the flip (its file is a dead one's, or it is stale and has none) never counts as lost.
test("a session that had crashed before the flip never rolls a release back; a stale one that still runs counts", async t => {
	const { writeFileSync } = await import("node:fs"), { sessionsSnapshot } = await import("../../scripts/release-watch.mjs");
	const runDir = mkdtempSync(join(tmpdir(), "phi-watch-crashed-")); t.after(() => rmSync(runDir, { recursive: true, force: true }));
	const now = Date.now(), put = (pid, sessionId) => writeFileSync(join(runDir, `${pid}.json`), JSON.stringify({ pid, sessionId, loadedAt: now - 3_600_000 }));
	put(21, "gone"); put(22, "reused"); put(23, "runs"); put(24, "resumed"); put(25, "resumed");
	const processes = { alive: pid => ![21, 25].includes(pid), starts: () => new Map([[22, now]]) };
	let rows = [{ id: "gone" }, { id: "reused" }, { id: "cleaned", stale: true }, { id: "runs", stale: true }, { id: "resumed" }, { id: "no-file" }];
	const at = await hub(t, () => rows), before = await sessionsSnapshot(at, runDir, processes), missing = new Map(), recovered = new Set();
	assert.deepEqual(before, [{ id: "gone", exited: true }, { id: "reused", exited: true }, { id: "cleaned", stale: true, exited: true }, { id: "runs", stale: true, pid: 23 }, { id: "resumed", pid: 24 }, { id: "no-file" }]);
	const check = min => checkOnce({ hub: at, before, runDir, missing, recovered, isAlive: pid => !pid || processes.alive(pid), starts: processes.starts, now: min * 60_000 });
	rows = [{ id: "runs" }, { id: "resumed" }, { id: "no-file" }]; await check(0); assert.equal(await check(10), "");
	rows = []; await check(11); assert.match(await check(20), /^3 of 6 .*runs, resumed, no-file/);
});

test("a retained stale row is not recovery; preexisting stale rows still count if missing", async t => {
  const { checkOnce } = await import("../../scripts/release-watch.mjs");
  let rows = [{ id: "healthy", stale: true }, { id: "old", stale: true }];
  const server = createServer((req, res) => res.end(req.url === "/api/sessions" ? JSON.stringify(rows) : "<html></html>"));
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  const recovered = new Set();
  const at = () => checkOnce({ hub: { base: `http://127.0.0.1:${server.address().port}`, token: "" }, before: [{ id: "healthy" }, { id: "old", stale: true }], recovered, isAlive: () => true, missingMs: 0 });
  assert.match(await at(), /1 of 2.*healthy/);
  rows = [{ id: "healthy" }];
  assert.match(await at(), /1 of 2.*old/);
  rows.push({ id: "old", stale: true });
  assert.equal(await at(), "");
  rows[1].stale = false;
  assert.equal(await at(), "");
  rows[1].stale = true;
  assert.match(await at(), /1 of 2.*old/);
});
