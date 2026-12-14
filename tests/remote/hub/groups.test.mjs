// @area relay/pins @speed commit
// @passes-on-base 2026-12-14: the read loop stops on stream end instead of spinning (no behaviour change when the stream works)
// brook 2026-12-13 (phi-personal docs/agents.md "Two tiers, the board, the sidebar"): "the board is the one source of truth
// (hub data): groups (a meta session and the sessions whose parent it is), sessions, running subagents, each run's state,
// todos, what waits on brook. The sidebar and the inspector only show it." Drag a session onto a group sets its parent.
// Rule: GET /api/groups is that board; a run is folded from its ~/.phi/runs/<id>.jsonl (engine RunEvents) into a label like
// `build: review 2/3`; POST /api/groups/parent sets a parent that wins over the snapshot's, survives a hub restart, never loops.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildBoard, foldRun, groupsHub, groupsRelayAllowed } from "../../../plugins/remote/hub/groups.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { sessionRole } from "../../../plugins/core/session-parent.ts";

const build = { start: "research", states: { research: { agent: "researcher", next: "work" }, work: { fanout: { agent: "worker", over: "tasks" }, next: "review" },
	review: { agent: "reviewer", choose: [{ if: "ok", go: "done" }, { else: "work", only: "redo", maxRounds: 3 }] }, done: { end: "done" } } };
const t0 = Date.now();
const reviewRun = (id = "r1", session = "orch") => [
	{ type: "started", id, name: "build", workflow: build, goal: "fix the sidebar", time: t0, session },
	{ type: "entered", state: "research", time: t0 }, { type: "slot_started", slot: 0, token: "a", time: t0 }, { type: "slot_ok", token: "a", result: { tasks: ["x", "y"] }, time: t0 },
	{ type: "completed", state: "research", result: {}, time: t0 },
	{ type: "entered", state: "work", items: ["x", "y"], time: t0 }, { type: "slot_started", slot: 0, token: "b", time: t0 }, { type: "slot_started", slot: 1, token: "c", time: t0 },
	{ type: "slot_ok", token: "b", result: {}, time: t0 }, { type: "slot_error", token: "c", error: "crashed", retry: true, time: t0 },
	{ type: "entered", state: "review", edge: "work->review", time: t0 + 5 },
];

test("a run log folds into its state, slots and `name: state round/max`", () => {
	const r = foldRun(reviewRun());
	assert.equal(r.label, "build: review 2/3");
	assert.equal(r.session, "orch");
	assert.deepEqual(r.slots, { queued: 1, running: 0, ok: 0, failed: 0 }, "review has one fresh slot");
	const work = foldRun(reviewRun().slice(0, 10));
	assert.equal(work.label, "build: work 1/3");
	assert.deepEqual(work.slots, { queued: 1, running: 0, ok: 1, failed: 0 }, "a retried slot is queued again");
	assert.equal(foldRun([...reviewRun(), { type: "ended", status: "done", time: 9 }]).label, "build: done");
	assert.equal(foldRun([{ type: "entered", state: "x" }]), undefined, "no started, no run");
	assert.equal(foldRun([{ type: "started", id: "q", name: "single", workflow: { start: "go", states: {} }, time: 1 }]).label, "single: go", "no back-edge, no round");
});

// brook 2026-12-14: the board read the starter from `session` on `started`, but phi-personal's run store writes it on its
// own `hub` lines (store.ts): `run` (parent = the starting session) and `session` (the pi session running a token).
// Rule: a log as the store writes it names its owner and its subagents; hub lines never change the run's state.
test("a run log as phi-personal's store writes it: owner from the `run` line, subagents from `session` lines", () => {
	const log = [{ hub: "run", parent: "phi-sess", cwd: "/x", by: "command" }, ...reviewRun("r2", undefined).map(e => e.type === "started" ? { ...e, session: undefined } : e)];
	log.splice(4, 0, { hub: "session", token: "a", session: "sub-a", tmux: "t", cwd: "/x" });
	log.splice(8, 0, { hub: "start", token: "b", state: "work", role: "worker", prompt: "p", attempt: 1 }, { hub: "session", token: "b", session: "sub-b", tmux: "t", cwd: "/x" });
	const r = foldRun(log);
	assert.equal(r.session, "phi-sess");
	assert.deepEqual(r.agents.sort(), ["sub-a", "sub-b"]);
	assert.equal(r.label, "build: review 2/3", "hub lines do not move the state");
});

// brook 12-14: the session role `orchestrator` is now `meta` (an area session leading its long-lived sessions).
test("groups: a meta session and its sessions; subagents stay out; needs-you lists questions, asks and failures", () => {
	const live = [
		{ id: "orch", name: "tools", cwd: "/t", busy: true, role: "meta" },
		{ id: "phi", name: "phi", cwd: "/p", busy: false, parent: "orch", asks: "merge?", todos: [{ text: "a", status: "done" }, { text: "b", status: "active" }, { text: "c", status: "pending" }] },
		{ id: "w1", name: "worker", cwd: "/p", busy: true, parent: "phi", role: "worker", run: "r1:work:b" },
		{ id: "lone", name: "lone", cwd: "/", busy: false },
	];
	const runs = [foldRun(reviewRun("r1", null)), { ...foldRun(reviewRun("r2", "lone")), status: "failed" }, { ...foldRun(reviewRun("r3", "orch")), asks: true }];
	const b = buildBoard(live, runs, {});
	assert.deepEqual(b.groups.map(g => [g.id, g.members]), [["orch", ["phi"]]], "w1 is a subagent: in its run, not a group member");
	const by = Object.fromEntries(b.sessions.map(s => [s.id, s]));
	assert.deepEqual(by.phi.todo, { done: 1, total: 3, active: "b" });
	assert.equal(by.w1.kind, "subagent"); assert.equal(by.w1.run, "r1"); assert.equal(by.orch.role, "meta");
	assert.equal(b.runs.find(r => r.id === "r1").session, "phi", "a run with no session belongs to its agents' parent");
	assert.deepEqual(b.needs.map(n => n.session ?? n.run), ["phi", "orch", "lone"]);
	assert.deepEqual(buildBoard(live, [], { phi: "" }).groups, [{ id: "orch", members: [] }], "a parent set to empty clears it");
	assert.deepEqual(buildBoard(live, [], { lone: "orch" }).groups[0].members, ["phi", "lone"], "a set parent wins");
});

test("the relay forwards the board read and the parent write (POST: the relay agent sends a body only with POST)", () => {
	assert.equal(groupsRelayAllowed("/api/groups", "GET"), true);
	assert.equal(groupsRelayAllowed("/api/groups/parent", "POST"), true);
	assert.equal(groupsRelayAllowed("/api/groups/parent", "PUT"), false);
});

test("role: the newest phi-agent entry, else the PHI_AGENT the session started with", () => {
	assert.equal(sessionRole([{ type: "custom", customType: "phi-agent", data: { role: "worker" } }, { type: "custom", customType: "phi-agent", data: { role: "meta" } }], "pi"), "meta");
	assert.equal(sessionRole([], " reviewer "), "reviewer");
	assert.equal(sessionRole([], undefined), undefined);
});

test("GET /api/groups, the `groups` event, POST /api/groups/parent (kept across a restart, no loops)", async t => {
	const home = mkdtempSync(join(tmpdir(), "phi-groups-")), runsDir = join(home, "runs");
	mkdirSync(runsDir);
	writeFileSync(join(runsDir, "r1.jsonl"), reviewRun().map(e => JSON.stringify(e)).join("\n") + "\n{\"type\":\"sl");
	const tk = "g".repeat(32), start = () => startRemoteHub({ token: tk, port: 0, transports: [], phiHome: home, plugins: [groupsHub({ runsDir, phiHome: home, tickMs: 50 })] });
	let hub = await start();
	t.after(() => hub.close());
	const headers = { authorization: `Bearer ${tk}`, "content-type": "application/json" }, base = () => `http://127.0.0.1:${hub.port}`;
	const put = (id, extra) => fetch(`${base()}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: id, cwd: "/tmp", busy: false, messages: [], ...extra }) });
	const get = async () => (await fetch(`${base()}/api/groups`, { headers })).json();
	const setParent = (session, parent) => fetch(`${base()}/api/groups/parent`, { method: "POST", headers, body: JSON.stringify({ session, parent }) });
	await put("orch", { role: "meta" }); await put("phi"); await put("w", { parent: "phi", run: "r1:work:b", role: "worker" });
	let b = await get();
	assert.equal(b.runs[0].label, "build: review 2/3", "a torn last line is skipped");
	assert.deepEqual(b.groups.map(g => [g.id, g.members]), [["orch", []]]);
	assert.equal((await setParent("phi", "orch")).status, 200);
	assert.equal((await setParent("orch", "phi")).status, 400, "a loop is refused");
	assert.equal((await setParent("phi", "phi")).status, 400);
	assert.equal((await setParent("x y", "orch")).status, 400);
	assert.deepEqual((await get()).groups[0].members, ["phi"]);
	// The event stream sends the board on connect and again on change.
	const ctl = new AbortController(), res = await fetch(`${base()}/api/events`, { headers, signal: ctl.signal }), rd = res.body.getReader(), dec = new TextDecoder();
	let text = "";
	// brook 2026-12-14: a closed stream throws; reading on after `done` spun a microtask loop for 14 h (the timeout never ran).
	const until = async re => { while (!re.test(text)) { const { done, value } = await rd.read(); if (done) throw new Error(`event stream ended before ${re}; got: ${text.slice(-300)}`); text += dec.decode(value); } };
	await until(/event: groups\ndata: .*"orch"/);
	text = "";
	writeFileSync(join(runsDir, "r1.jsonl"), [...reviewRun(), { type: "ended", status: "done", time: t0 + 9 }].map(e => JSON.stringify(e)).join("\n"));
	await until(/event: groups\ndata: .*build: done/);
	ctl.abort();
	await hub.close();
	hub = await start();
	await put("orch", { role: "meta" }); await put("phi");
	b = await get();
	assert.deepEqual(b.groups[0].members, ["phi"], "the parent brook set survives a hub restart");
});
