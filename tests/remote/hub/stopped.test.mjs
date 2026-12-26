// @area relay/pins @speed commit
// tools 2026-12-24 (the tmux server died, 14 sessions left the sidebar): only a close on purpose removes a session; any other
// end keeps it as stopped. Bringing one back never starts a second Pi. No tmux and no Pi here: both are stand-ins.
import assert from "node:assert/strict";
import test from "node:test";
import { startOf, stoppedSessions } from "../../../plugins/remote/hub/stopped.ts";

const row = (id, o = {}) => ({ id, name: id.toLowerCase(), cwd: "/w", pid: 10, started: "Mon", createdAt: 1, ...o });
function rig(o = {}) {
	const procs = new Map(), live = new Set(), launched = [];
	const s = stoppedSessions({ live: id => live.has(id), changed() {}, startOf: pid => procs.get(pid), panes: async () => [], running: () => new Set(), launchedAt: () => 0, launching() {}, registerMs: 60,
		launch: async r => { launched.push(r.id); if (o.fails?.includes(r.id)) throw new Error("boom"); if (!o.silent?.includes(r.id)) { live.add(r.id); s.joined(r.id, 99); } }, ...o.deps });
	return { s, procs, live, launched, ids: () => s.list().map(r => r.id) };
}

test("a close on purpose and a run's helper leave; any other end stays as stopped", () => {
	const { s, ids } = rig();
	s.ended(row("A"), true); s.ended(row("B", { run: "r:1" }), false); s.ended(row("C", { parent: "P", role: "meta" }), false);
	assert.deepEqual(ids(), ["C"]);
	assert.equal(s.list()[0].parent, "P"); assert.equal(s.list()[0].role, "meta");
});
test("a process still exiting is stopped once it is gone; one that moved to another session is not", () => {
	const { s, procs, ids } = rig();
	procs.set(10, "Mon"); procs.set(11, "Tue");
	s.ended(row("A"), false); s.ended(row("B", { pid: 11, started: "Tue" }), false);
	assert.deepEqual(ids(), []); assert.equal(s.saved().length, 2, "saved already, in case the hub restarts now");
	s.joined("B2", 11); procs.clear();
	assert.equal(s.sweep(), true); assert.deepEqual(ids(), ["A"]);
});
test("a pid reused by another process does not count as running; the same process does", async () => {
	const { s, procs, launched } = rig();
	s.ended(row("A"), false); s.ended(row("B"), false); procs.set(10, "Mon");
	assert.equal((await s.begin(row("A"), async () => assert.fail("a second Pi"))).status, 409);
	procs.set(10, "Friday"); const a = await s.begin(row("B"), async r => { launched.push(r.id); });
	assert.equal(a.status, 202); assert.deepEqual(launched, ["B"]); await a.up;
	assert.equal(startOf(process.pid), startOf(process.pid)); assert.ok(startOf(process.pid));
});
test("two bring-backs at once start one Pi", async () => {
	const { s, live } = rig(); s.ended(row("A"), false); let n = 0;
	const go = () => s.begin(row("A"), async () => { n++; live.add("A"); });
	const r = await Promise.all([go(), go()]);
	assert.deepEqual(r.map(x => x.status).sort(), [202, 409]); assert.equal(n, 1);
});
test("one that came up and ended again at once can be resumed at once", async () => {
	const { s, live } = rig({ silent: ["A"], deps: { registerMs: 5_000 } }); s.ended(row("A"), false);
	const a = await s.begin(row("A"), async () => {});
	live.add("A"); s.joined("A", 99); live.delete("A"); s.ended(row("A"), false);
	assert.equal(await a.up, true);
	assert.equal((await s.begin(row("A"), async () => {})).status, 202); assert.equal(s.list()[0].error, undefined);
});
test("one that came up and was closed on purpose can be resumed at once", async () => {
	const at = new Map(), { s, live } = rig({ deps: { launchedAt: id => at.get(id) ?? 0, launching: (id, t = Date.now()) => at.set(id, t) } });
	for (const n of [1, 2]) {
		assert.equal((await s.begin(row("A"), async () => { live.add("A"); s.joined("A", 99); })).status, 202, `resume ${n}`);
		live.delete("A"); s.ended(row("A"), true);
	}
});
test("refused while a pane runs that session, or when tmux gives no answer", async () => {
	for (const panes of [async () => ["env X=1 node pi --session '/s/2026_A.jsonl'"], async () => ["node pi --session-id 'A'"], async () => { throw new Error("timeout"); }]) {
		const { s } = rig({ deps: { panes } }); s.ended(row("A"), false);
		assert.equal((await s.begin(row("A"), async () => assert.fail("a second Pi"))).status, 409);
		assert.ok(s.has("A")); assert.equal(s.remove("A").status, 200, "the claim is given back");
	}
	const { s } = rig({ deps: { panes: async () => ["node pi --session-id 'AA'"] } }); s.ended(row("A"), false);
	assert.equal((await s.begin(row("A"), async () => {})).status, 202, "another id that contains it is not it");
});
test("refused while its Pi runs outside Phi: a plain terminal, or remote off", async () => {
	const { s } = rig({ deps: { running: () => new Set(["A"]) } }); s.ended(row("A"), false);
	assert.equal((await s.begin(row("A"), async () => assert.fail("a second Pi"))).status, 409);
});
test("refused while another starter (the reopen after a Mac restart) is opening it; its own start is noted for them", async () => {
	const noted = [];
	for (const [ago, status] of [[0, 409], [90_000, 202]]) { // 0: it began after the session had stopped
		const { s } = rig({ deps: { launchedAt: () => Date.now() - ago, launching: id => noted.push(id) } }); s.ended(row("A"), false);
		assert.equal((await s.begin(row("A"), async () => {})).status, status);
	}
	assert.deepEqual(noted, ["A"]);
	const at = new Map(), { s } = rig({ fails: ["B"], deps: { launchedAt: id => at.get(id) ?? 0, launching: (id, t = Date.now()) => at.set(id, t) } });
	s.ended(row("B"), false); await s.all();
	assert.equal((await s.begin(row("B"), async () => {})).status, 202, "a failed start may be tried again at once");
	at.set("C", Date.now() - 50); s.ended(row("C"), false);
	assert.equal((await s.begin(row("C"), async () => {})).status, 202, "it came up and ended since, so it is not starting");
});
test("bring back all: oldest first, goes on past failures and names them", async () => {
	const { s, launched, ids } = rig({ fails: ["B"], silent: ["C"] });
	["A", "B", "C", "D"].forEach((id, i) => s.ended(row(id, { createdAt: i }), false));
	const r = await s.all();
	assert.deepEqual(launched, ["A", "B", "C", "D"]); assert.deepEqual(r.back, ["A", "D"]);
	assert.deepEqual(r.failed.map(f => [f.name, f.error]), [["b", "Could not start Pi: boom"], ["c", "it did not come up in time"]]);
	assert.deepEqual(ids().sort(), ["B", "C"], "the failed ones stay");
});

test("delete and resume never overlap: the second is refused, and a running or missing chat stays listed", async () => {
	const { s, live, ids } = rig();
	for (const id of ["A", "B", "C"]) s.ended(row(id), false);
	let done; const slow = new Promise(ok => { done = ok; });
	const del = s.erase("A", () => slow);
	assert.equal((await s.begin(row("A"), async () => {})).status, 409);
	done(true);
	assert.equal((await del).status, 200);
	live.add("B");
	assert.equal((await s.erase("B", async () => assert.fail("deleted under a running Pi"))).status, 409);
	assert.equal((await s.erase("C", async () => false)).status, 409);
	assert.deepEqual(ids().sort(), ["B", "C"]);
});
