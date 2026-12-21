// @area relay/pins @speed commit
// @passes-on-base 2026-12-14: the read loop stops on stream end instead of spinning (no behaviour change when the stream works)
// brook 2026-12-13 (phi-personal docs/agents.md "Two tiers, the board, the sidebar"): "the board is the one source of truth
// (hub data): groups (a meta session and the sessions whose parent it is), sessions, running subagents, each run's state,
// what waits on brook. The sidebar and the inspector only show it." Drag a session onto a group sets its parent.
// Rule: GET /api/groups is that board; a run is folded from its ~/.phi/runs/<id>.jsonl (engine RunEvents) into a label like
// `build: review 2/3`; POST /api/groups/parent sets a parent that wins over the snapshot's, survives a hub restart, never loops.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { buildBoard, currentId, foldRun, groupsHub, groupsRelayAllowed, relinkParents } from "../../../plugins/remote/hub/groups.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { sessionRole } from "../../../plugins/core/session-parent.ts";
import { inspectorHelpers } from "../../../plugins/remote/session/remote-helpers.ts";
import { cleanHelpers } from "../../../plugins/remote/hub/workspace-routes.ts";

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
test("repository metadata keeps subfolders and worktrees together and leaves no-git leads ungrouped", () => {
	const root = mkdtempSync(join(tmpdir(), "groups-repo-")), repo = join(root, "repo"), subfolder = join(repo, "packages", "app"), worktree = join(root, "worktree"), plain = join(root, "plain");
	mkdirSync(subfolder, { recursive: true }); mkdirSync(plain, { recursive: true });
	execFileSync("git", ["init", "-q", repo]); execFileSync("git", ["-C", repo, "config", "user.email", "test@example.com"]); execFileSync("git", ["-C", repo, "config", "user.name", "Test"]);
	writeFileSync(join(repo, "README"), "repo"); execFileSync("git", ["-C", repo, "add", "."]); execFileSync("git", ["-C", repo, "commit", "-qm", "init"]); execFileSync("git", ["-C", repo, "worktree", "add", "-q", worktree]);
	const b = buildBoard([{ id: "plain", name: "desk", cwd: plain, busy: false, role: "meta" }, { id: "sub", name: "sub", cwd: subfolder, busy: false, parent: "plain" }, { id: "wt", name: "wt", cwd: worktree, busy: false, parent: "plain" }], [], {}), by = Object.fromEntries(b.sessions.map(s => [s.id, s]));
	assert.equal(by.sub.repo, realpathSync(repo)); assert.equal(by.wt.repo, realpathSync(repo)); assert.equal(by.sub.area, basename(dirname(repo))); assert.equal(by.plain.repo, undefined);
});

test("desk > area > repo retains lead and worker nesting", () => {
	const root = mkdtempSync(join(tmpdir(), "groups-shape-")), repo = join(root, "tools", "phi"); mkdirSync(repo, { recursive: true }); execFileSync("git", ["init", "-q", repo]);
	const b = buildBoard([{ id: "desk", name: "desk", cwd: root, role: "meta", busy: false }, { id: "lead", name: "lead", cwd: repo, parent: "desk", busy: false }, { id: "worker", name: "worker", cwd: repo, parent: "lead", role: "worker", run: "r:x", busy: true }], [], {}), by = Object.fromEntries(b.sessions.map(s => [s.id, s]));
	assert.equal(by.lead.parent, "desk"); assert.equal(by.worker.parent, "lead"); assert.equal(by.lead.repo, realpathSync(repo));
});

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
	assert.equal(by.phi.todo, undefined, "no todo on the board (brook 12-14: todo counts on rows were \"so ugly\")");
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

// brook 2026-12-14: "a session started without a session file (e.g. `otty tab new ... pi --name tools`) gets a new id on
// each /reload, which orphaned its children today (phi/hub/phi-ext pointed at a dead id) ... when a session re-registers
// under a new id with the same pid (or the same name and cwd, the old id gone), move the links from the old id to the new one."
// Rule (fake registry, relinkParents): a new id in the old one's pid takes its links: the parent brook set on it, every
// parent brook set to it, and children whose snapshot still names the old id sit under the new one (currentId). With no
// pid, the one new live session with the same name and cwd does, once the old id is gone. An id last live over an hour
// ago, a second candidate, or a live old id moves nothing.
test("a session back under a new id (same pid, or same name and cwd) keeps its links", () => {
	const s = (id, x = {}) => ({ id, name: x.name ?? id, cwd: x.cwd ?? "/w", busy: false, ...x });
	const t = 1_000_000;
	let r = relinkParents({}, [s("tools-1", { name: "tools", pid: 40806, role: "meta" }), s("phi", { parent: "tools-1" }), s("hub"), s("life", { role: "meta" })], { hub: "tools-1", "tools-1": "life" }, t);
	assert.deepEqual(r.moved, [], "first sight: nothing to move");
	// /reload: tools comes back as tools-2 in the same process; phi's snapshot still names tools-1 (its PI_SESSION_ID).
	const after = [s("tools-2", { name: "tools", pid: 40806, role: "meta" }), s("phi", { parent: "tools-1" }), s("hub"), s("life", { role: "meta" })];
	r = relinkParents(r.known, after, r.parents, t + 5000);
	assert.deepEqual(r.moved, [["tools-1", "tools-2"]]);
	assert.deepEqual(r.parents, { hub: "tools-2", "tools-2": "life" }, "brook's links move to the new id");
	assert.equal(currentId(r.known, "tools-1"), "tools-2");
	const b = buildBoard(after, [], r.parents, id => currentId(r.known, id));
	assert.deepEqual(b.groups.find(g => g.id === "tools-2")?.members.sort(), ["hub", "phi"], "phi (snapshot) and hub (brook) are under tools again");
	assert.deepEqual(relinkParents(r.known, after, r.parents, t + 9000).moved, [], "moved once");
	// A second reload chains: tools-1 -> tools-2 -> tools-3.
	r = relinkParents(r.known, after.map(x => x.id === "tools-2" ? s("tools-3", { name: "tools", pid: 40806, role: "meta" }) : x), r.parents, t + 20000);
	assert.equal(currentId(r.known, "tools-1"), "tools-3"); assert.equal(r.parents.hub, "tools-3");
	// A re-register can carry a wrong snapshot parent before relink runs. The
	// persisted parent map must still win over that stale value.
	r = relinkParents(r.known, [s("tools-4", { name: "tools", pid: 40806, role: "meta" })], { ...r.parents, "tools-4": "wrong" }, t + 25_000);
	assert.equal(r.parents["tools-4"], "life", "reload relink restores the persisted parent instead of keeping the stale destination");
	// No pid: the same name and cwd, the old id gone.
	let n = relinkParents({}, [s("ml-1", { name: "ml" }), s("x")], { x: "ml-1" }, t);
	n = relinkParents(n.known, [s("ml-2", { name: "ml" }), s("x")], n.parents, t + 1000);
	assert.equal(n.parents.x, "ml-2");
	// Not moved: the old id still live, two candidates, or last live over an hour ago.
	let k = relinkParents({}, [s("a-1", { name: "a" }), s("y")], { y: "a-1" }, t);
	assert.deepEqual(relinkParents(k.known, [s("a-1", { name: "a" }), s("a-2", { name: "a" }), s("y")], k.parents, t + 1000).moved, [], "old id live: two sessions named a");
	assert.deepEqual(relinkParents(k.known, [s("a-2", { name: "a" }), s("a-3", { name: "a" }), s("y")], k.parents, t + 1000).moved, [], "two candidates: no guess");
	assert.deepEqual(relinkParents(k.known, [s("a-2", { name: "a" }), s("y")], k.parents, t + 3_700_000).moved, [], "gone over an hour: not the same session");
	k = relinkParents({}, [s("p-1", { pid: 7 })], {}, t);
	assert.deepEqual(relinkParents(k.known, [s("p-2", { pid: 7, name: "other" })], { z: "p-1" }, t + 4_000_000).moved, [], "a reused pid an hour later is another process");
});

test("the hub moves the links when a session re-registers under a new id in the same pid (kept in phi.db)", async t => {
	const home = mkdtempSync(join(tmpdir(), "phi-relink-")), tk = "r".repeat(32);
	const hub = await startRemoteHub({ token: tk, port: 0, transports: [], phiHome: home, plugins: [groupsHub({ runsDir: join(home, "runs"), phiHome: home, tickMs: 30 })] });
	t.after(() => hub.close());
	const headers = { authorization: `Bearer ${tk}`, "content-type": "application/json" }, base = `http://127.0.0.1:${hub.port}`;
	const put = (id, extra) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: id, cwd: "/w", busy: false, messages: [], ...extra }) });
	const get = async () => (await fetch(`${base}/api/groups`, { headers })).json();
	const until = async (ok, what) => { for (let i = 0; i < 100; i++) { const b = await get(); if (ok(b)) return b; await new Promise(r => setTimeout(r, 30)); } assert.fail(what); };
	await put("tools-1", { name: "tools", pid: 40806, role: "meta" }); await put("phi", { parent: "tools-1" }); await put("hub");
	await fetch(`${base}/api/groups/parent`, { method: "POST", headers, body: JSON.stringify({ session: "hub", parent: "tools-1" }) });
	await until(b => b.groups.find(g => g.id === "tools-1")?.members.length === 2, "tools-1 leads phi and hub");
	await fetch(`${base}/agent/tools-1`, { method: "DELETE", headers });
	await put("tools-2", { name: "tools", pid: 40806, role: "meta" });
	const b = await until(b => b.groups.find(g => g.id === "tools-2")?.members.length === 2, "tools-2 leads phi and hub after the reload");
	assert.equal(b.sessions.find(s => s.id === "phi").parent, "tools-2");
	const { kvGet } = await import("../../../plugins/core/phidb.ts");
	assert.equal(kvGet("session-parents", {}, home).hub, "tools-2", "brook's link is rewritten in phi.db");
});

// brook 12-20 (/v2/ readiness item 5): "under phi-personal-2 two rows both read "phi-personal": those are its subagent
// workers (sessions whose name defaults to their cwd basename). Show the worker's task name instead."
// Rule: a parent's snapshot links each helper run to the pi session it runs as; the board carries labels {session id: task};
// a row brook did not name shows its label, a named session keeps its name (both pages: core/js/07-side-model.ts sideName).
const side = (await import("../../../plugins/remote/web/core/js/07-side-model.ts")).default;
const model = (await import("../../../plugins/remote/web/term/script/02-model.ts")).default;
const page = new Function("esc", "api", "lucideSvg", `${side}\n${model}\nreturn { sideName, tabTitle, set: b => { sideBoard = b; } };`)(s => String(s), async () => ({}), () => "");

test("two workers in the same folder with different tasks show two different names", () => {
	const d = mkdtempSync(join(tmpdir(), "phi-wn-")), parentFile = join(d, "2026-12-20_P.jsonl");
	for (const [run, id] of [["r1", "W1"], ["r2", "W2"]]) { mkdirSync(join(d, "2026-12-20_P", run, "run-0"), { recursive: true }); writeFileSync(join(d, "2026-12-20_P", run, "run-0", "session.jsonl"), JSON.stringify({ type: "session", id, cwd: "/w/phi-personal" }) + "\n"); }
	const helpers = cleanHelpers(inspectorHelpers([{ runId: "r1", agent: "worker", task: "fix agy idle timer" }, { runId: "r2", agent: "worker", task: "account chain" }, { runId: "r3", agent: "worker", task: "not started" }], parentFile));
	assert.deepEqual(helpers.map(h => h.session), ["W1", "W2", undefined]);
	const live = [
		{ id: "P", name: "phi-personal-2", named: true, cwd: "/w/phi-personal", busy: false, helpers },
		{ id: "W1", name: "phi-personal", named: false, cwd: "/w/phi-personal", busy: true, parent: "P" },
		{ id: "W2", name: "phi-personal", named: false, cwd: "/w/phi-personal", busy: true, parent: "P" },
		{ id: "N", name: "mine", named: true, cwd: "/w/x", busy: false },
	];
	live[0].helpers.push({ session: "N", task: "should not rename a named session" });
	const board = buildBoard(live, [], {});
	assert.deepEqual(board.labels, { W1: "fix agy idle timer", W2: "account chain" });
	page.set(board);
	// v1 (hub /api/sessions rows: name + named)
	assert.deepEqual(live.map(s => page.sideName(s.id, s.name, s.named)), ["phi-personal-2", "fix agy idle timer", "account chain", "mine"]);
	// v2 (state-log rows: an unnamed worker's name is null, the folder is the fallback)
	const row = (id, name) => ({ id, outside: true, folder: "phi-personal", program: "pi", session: { id, name } });
	assert.deepEqual([row("W1", null), row("W2", null), row("X", null), row("N", "mine")].map(t => page.tabTitle(t, {})), ["fix agy idle timer", "account chain", "phi-personal", "mine"]);
});

// brook 12-21 (phi-personal-2: "phi-perf leads" drawn as its own group; a dead session drawn as a phantom lead):
// Rule: only a desk or meta lead makes a group; a plain session's children are counted as its `workers`; a parent that is
// not live is dropped.
test("board: only desk and meta leads group; a plain lead counts workers; a dead parent is dropped", () => {
	const s = (id, role, parent) => ({ id, name: id, cwd: "/w", busy: false, ...(role ? { role } : {}), ...(parent ? { parent } : {}) });
	const b = buildBoard([s("D", "desk"), s("M", "meta", "D"), s("P", undefined, "M"), s("W1", undefined, "P"), s("W2", undefined, "P"), s("X", undefined, "dead-id")], [], {});
	assert.deepEqual(b.groups, [{ id: "D", members: ["M"] }, { id: "M", members: ["P"] }]);
	const by = Object.fromEntries(b.sessions.map(x => [x.id, x]));
	assert.equal(by.P.workers, 2);
	assert.equal(by.X.parent, undefined);
	assert.ok(!JSON.stringify(b).includes("dead-id"));
});
