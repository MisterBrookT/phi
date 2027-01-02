// @area health @speed pr
// 2026-12-30: phi tells of its own broken releases, with no other package installed. Rules: every row the release scripts
// write for a failure becomes one message, said once, again when it changes, and once when it is over; what cannot be
// known now changes nothing; the named session gets it, the phones when it does not run; off = nothing is read or sent.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { kvDel, kvGet, kvSet } from "../../../plugins/core/phidb.ts";
import { nightFindings, readNight, releaseFindings, sender, startReleaseAlerts, tellFindings } from "../../../plugins/remote/hub/release-alerts.ts";

const MIN = 60_000, NOW = 1_798_000_000_000;
const found = (rows, wokeAt = 0) => releaseFindings(k => rows[k], NOW, wokeAt);
const bad = f => Object.keys(f).filter(k => f[k]);

test("each failure row is one finding; empty rows are none", () => {
	assert.deepEqual(bad(found({ "release-refusal": null, "release-rolled-back": "", "release-pair": "", "relay-deploy-failed": "", "release-fetch-fails": "0", "release-checked": { at: NOW - MIN }, nightly: { head: "abc", bump: { kept: true, from: "1.8.0", to: "1.9.0" } } })), []);
	const cases = [
		["refused", { "release-refusal": { sha: "abc", why: "types failed" } }, /abc was refused: types failed/],
		["refused", { "release-refusal": { sha: "abc", why: "slow", late: true } }, /waiting, not refused: slow/],
		["rolled back", { "release-rolled-back": { release: "abc", to: "def", why: "hub down" } }, /abc was rolled back to def: hub down/],
		["fetch", { "release-fetch-fails": "5" }, /git fetch failed/],
		["relay", { "relay-deploy-failed": { sha: "abc", tries: 3 } }, /did not deploy for abc after 3 tries/],
		["upgrade", { "release-upgrade-broken": { sha: "abc", why: "no start" } }, /upgrade check is broken/],
		["pair check", { "release-pair": { sha: "abc", result: "broken", why: "tests/x.test.mjs" } }, /pair check is broken, not the commit.*abc.*tests\/x\.test\.mjs/],
		["pair check", { "release-pair": { sha: "abc", result: "busy" } }, /abc.*30 minutes.*keeps trying/],
		["pi update", { nightly: { head: "abc", bump: { from: "1.8.0", to: "1.9.0", why: "2 files failed", url: "u" } } }, /Pi 1\.9\.0 did not go in, staying on 1\.8\.0: 2 files failed u/],
		["checks", { "release-checked": { at: NOW - 31 * MIN } }, /no release check has finished/],
	];
	for (const [id, rows, text] of cases) { const f = found(rows); assert.deepEqual(bad(f), [id]); assert.match(f[id], text); }
	assert.deepEqual(bad(found({ "release-fetch-fails": "4", "relay-deploy-failed": { sha: "abc", tries: 2 } })), [], "still trying");
});

test("stopped checks are not known just after a wake or while fetches fail", () => {
	const old = { "release-checked": { at: NOW - 60 * MIN } };
	assert.equal(found(old, NOW - 5 * MIN).checks, undefined);
	assert.equal(found({ ...old, "release-fetch-fails": "9" }).checks, undefined);
	assert.equal(found({}).checks, undefined);
});

test("the nightly: red, late, cancelled, and GitHub not reachable", async () => {
	assert.deepEqual(bad(nightFindings({ conclusion: "failure", url: "u", scheduledAt: NOW }, NOW)), ["nightly"]);
	assert.deepEqual(bad(nightFindings({ conclusion: "success", url: "u", scheduledAt: NOW - 33 * 60 * MIN }, NOW)), ["nightly schedule"]);
	assert.deepEqual(bad(nightFindings({ conclusion: "cancelled", url: "u" }, NOW)), []);
	assert.deepEqual(nightFindings(await readNight(async () => { throw new Error("offline"); }), NOW), {});
	const night = await readNight(async args => JSON.stringify([args.includes("schedule") ? { createdAt: new Date(NOW).toISOString() } : { conclusion: "failure", url: "u" }]));
	assert.deepEqual(night, { conclusion: "failure", url: "u", scheduledAt: NOW });
});

test("said once, again when it changes, once when over; not known keeps it, not told is tried again", () => {
	const out = [], tell = t => { out.push(t); return true; };
	let told = tellFindings({ relay: "a" }, {}, () => false);
	assert.deepEqual(told, {});
	for (const text of ["a", "a", undefined, "b", "", ""]) told = tellFindings({ relay: text }, told, tell);
	assert.deepEqual(out, ["phi (relay): a", "phi (relay): b", "phi (relay): over, it is fine again"]);
	assert.deepEqual(told, {});
});

const fakeHub = (live = [], takes = true) => { const queued = [], pushed = []; return { queued, pushed, liveSessions: () => live, queue: (id, t) => takes && !!queued.push([id, t]), notify: m => pushed.push(m.body) }; };
test("the named session gets it; the phones when none is named, it is not there or does not take it", () => {
	const there = fakeHub([{ id: "1", name: "phi" }]);
	sender(there, "phi")("x");
	assert.deepEqual([there.queued, there.pushed], [[["1", "x"]], []]);
	for (const [hub, name] of [[fakeHub([{ id: "1", name: "phi" }]), ""], [fakeHub(), "phi"], [fakeHub([{ id: "1", name: "phi" }], false), "phi"]]) { sender(hub, name)("x"); assert.deepEqual([hub.queued, hub.pushed], [[], ["x"]]); }
});

test("off sends nothing; switched on it says so once, then a real row", async t => {
	const hub = fakeHub([{ id: "1", name: "phi" }]), config = { on: false, session: "phi" };
	kvDel("release-alerts");
	const w = startReleaseAlerts({ config: () => config, ctx: () => hub, everyMs: 1e8, night: async () => undefined, woke: () => 0 });
	t.after(() => w.stop());
	kvSet("release-rolled-back", { release: "abc", to: "def", why: "hub down" });
	await w.look();
	assert.deepEqual([hub.queued, kvGet("release-alerts", null)], [[], null]);
	config.on = true;
	await w.look(); await w.look();
	assert.equal(hub.queued.length, 2);
	assert.match(hub.queued[0][1], /\(watch\): on/);
	assert.match(hub.queued[1][1], /rolled back/);
	kvSet("release-rolled-back", ""); await w.look();
	assert.match(hub.queued[2][1], /rolled back\): over/);
});
