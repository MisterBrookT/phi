// @area relay/pins @speed commit
// @passes-on-base timing only (2026-12-12): a longer watch window so a slow CI runner gets 2 checks in; the rules are unchanged
// brook 2026-12-12: "a release must never break my running sessions again." Rule: for 10 minutes after a release goes
// live, every 30 s, the phi hub answers, the page loads, and the sessions reporting do not drop by more than 1 against
// just before the flip (a session whose pid is gone exited on its own and does not count). A failure flips ~/.phi/live
// back to the previous release, holds the bad one (--follow waits for a newer commit), logs it, and adds one 4u item.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readlinkSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { shouldSkip } from "../../scripts/release.mjs";
import { checkOnce, watch } from "../../scripts/release-watch.mjs";

/** A test phi hub on a spare port: /api/sessions lists `ids()`, / is the page (unless `page` is false). */
async function hub(t, ids, { page = true } = {}) {
	const s = createServer((req, res) => {
		if (req.url === "/api/sessions") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(ids().map(id => ({ id })))); }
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
const fast = { watchMs: 3000, everyMs: 1, sleep: () => new Promise(r => setTimeout(r, 5)) };
const before = [{ id: "s1", pid: 11 }, { id: "s2", pid: 12 }, { id: "s3", pid: 13 }, { id: "s4", pid: 14 }];

test("a live flip that drops sessions is rolled back, held, and put on 4u once", async t => {
	const { h, a, b } = home(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b); flip(join(h, "live.previous"), a);
	const items = [];
	const out = await watch({ phiHome: h, release: b, previous: a, before, hub: await hub(t, () => ["s1", "s2"]), isAlive: () => true, addFourU: i => items.push(i), ...fast });
	assert.equal(out, "rolled back");
	assert.equal(readlinkSync(join(h, "live")), a);
	assert.equal(readlinkSync(join(h, "live.previous")), b);
	assert.equal(items.length, 1);
	assert.match(items[0].text, /release b was rolled back to a: 2 of 4 sessions stopped reporting/);
	const { kvGet } = await import("../../plugins/core/phidb.ts");
	assert.equal(shouldSkip({ sha: "b", live: "a", failed: "", follow: true, held: kvGet("release-held", "", h) }), "was rolled back; waiting for a new commit");
	assert.equal(shouldSkip({ sha: "c", live: "a", failed: "", follow: true, held: kvGet("release-held", "", h) }), "", "a newer commit goes ahead");
});

test("a healthy release stays live; one session lost, or sessions that exited on their own, do not roll back", async t => {
	const { h, a, b } = home(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b);
	const items = [];
	// s2 is gone (allowed: 1); s3 and s4 exited on their own (pid gone).
	const out = await watch({ phiHome: h, release: b, previous: a, before, hub: await hub(t, () => ["s1"]), isAlive: pid => pid < 13, addFourU: i => items.push(i), ...fast });
	assert.equal(out, "ok");
	assert.equal(readlinkSync(join(h, "live")), b);
	assert.equal(items.length, 0);
});

// brook 2026-12-12: the watch rolled back a healthy release on one slow hub answer (busy with the relay deploy).
// Rule: a failure counts only when it holds for STRIKES checks in a row; one blip followed by a pass stays live.
test("one failed check followed by a good one does not roll back", async t => {
	const { h, a, b } = home(t);
	const { flip } = await import("../../scripts/release.mjs");
	flip(join(h, "live"), b);
	const items = [];
	let n = 0; // the 1st answer lists only s1 (a blip: 3 of 4 gone), every later one all four
	const out = await watch({ phiHome: h, release: b, previous: a, before, hub: await hub(t, () => (n++ === 0 ? ["s1"] : ["s1", "s2", "s3", "s4"])), isAlive: () => true, addFourU: i => items.push(i), ...fast });
	assert.equal(out, "ok");
	assert.equal(readlinkSync(join(h, "live")), b);
	assert.equal(items.length, 0);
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
