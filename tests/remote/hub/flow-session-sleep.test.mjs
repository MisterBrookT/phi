// @area relay/pins @speed pr
// @passes-on-base 2026-12-30: only the timing of the restart test, for a slow runner; the rules are unchanged
// brook 2026-12-29: "a session idle for 30 minutes ends its agent process but stays in the list, and wakes when needed.
// Simple, nothing lost, nothing working broken." The hub's half (hub/sleep.ts, hub/pi-agent.ts), against a stand-in for the Pi.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
process.env.STATE_EVENTS = join(mkdtempSync(join(tmpdir(), "phi-sleep-events-")), "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { groupsHub } = await import("../../../plugins/remote/hub/groups.ts");
const pids = [];
const newPid = () => { const p = Number(execFileSync("sh", ["-c", "sleep 600 >/dev/null 2>&1 & echo $!"], { encoding: "utf8" }).trim()); pids.push(p); return p; };
const kill = p => { try { process.kill(p); } catch { /* gone */ } };
process.on("exit", () => pids.forEach(kill));
const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, MIN = 60_000;
const until = async (what, f) => { for (let i = 0; i < 150; i++) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 20)); } assert.fail(what); };

/** A hub with one 30-minute rule, and stand-ins for Pis: `pi(id)` registers one that polls, and obeys a sleep unless `refuses`. */
async function setup(t, { sleep = { on: true, minutes: 30, only: [] }, failing = false } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "phi-sleep-")), sessionsDir = join(dir, "sessions"), launched = [], opened = [], alive = new Map(), loops = [];
	mkdirSync(join(sessionsDir, "w"), { recursive: true });
	const s = { dir, sleep, launched, opened, closed: [], hub: undefined, base: "", failing, ctx: undefined, asked: 0 };
	s.start = async (timing = {}) => {
		s.hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: dir, sessionsDir, termSocket: join(dir, "term.sock"), sleep: () => { s.asked++; return s.sleep; },
			timing: { staleMs: 300, sweepMs: 30, openMs: 0, ...timing }, stopped: { panes: async () => [], registerMs: 400, running: () => new Set() },
			plugins: [groupsHub({ runsDir: join(dir, "runs"), phiHome: dir }), ctx => { s.ctx = ctx; return { sessionClosed: id => s.closed.push(id) }; }],
			onRegistered: (open, quit) => { opened.push({ open: open.map(o => o.id), quit }); },
			launch: async (cwd, file) => { launched.push(file); if (s.failing) throw new Error("no tmux"); } });
		s.base = `http://127.0.0.1:${s.hub.port}`;
		// A live session in use: the hub reads the setting for it at every sweep, so sweeps can be counted.
		await call("/agent/probe", "PUT", { name: "probe", named: true, cwd: dir, busy: true, messages: [], pid: process.pid });
	};
	const call = async (path, method = "GET", body) => { const r = await fetch(s.base + path, { method, headers, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => undefined) }; };
	s.call = call;
	s.row = async id => (await call("/api/sessions")).body.find(r => r.id === id);
	s.pi = async (id, { idleMin = 45, busy, refuses = false, due, says = true, onLeave, ...extra } = {}) => {
		writeFileSync(join(sessionsDir, "w", `2026-12-29T00-00-00-000Z_${id}.jsonl`), JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-29T00:00:00.000Z", cwd: dir }) + "\n");
		const p = { id, pid: newPid(), asked: 0, got: [], stop: false };
		alive.get(id)?.end(); alive.set(id, p);
		p.end = () => { p.stop = true; p.ctl?.abort(); kill(p.pid); };
		p.put = more => call(`/agent/${id}`, "PUT", { name: id, named: true, cwd: dir, busy: false, messages: [{ id: "0", role: "user", text: "hi" }], pid: p.pid, ...(says ? { sleep: { since: Date.now() - idleMin * MIN, ...(busy ? { busy } : {}) } } : {}), ...extra, ...more });
		await p.put();
		loops.push((async () => {
			while (!p.stop) {
				p.ctl = new AbortController();
				const r = await fetch(`${s.base}/agent/${id}/next?got=${p.got.map(m => m.cid).join(",")}`, { headers, signal: p.ctl.signal }).then(r => r.json()).catch(() => undefined);
				if (!r) continue;
				for (const m of r.prompts ?? []) {
					if (m.action !== "sleep") { p.got.push(m); continue; }
					p.asked++;
					if (refuses) continue;
					p.stop = true; await onLeave?.();
					await call(`/agent/${id}?asleep=1${due ? `&due=${due}` : ""}`, "DELETE");
					if (!p.lingers) kill(p.pid);
				}
			}
		})());
		return p;
	};
	// The hub closes last: a sign-off cut off by it fails the file after its tests, without a name (CI 2026-12-30).
	t.after(async () => { for (const p of alive.values()) p.end(); await Promise.all(loops); await s.hub.close(); });
	await s.start();
	return s;
}
const asleep = (s, id) => until(`${id} is asleep`, async () => (await s.row(id))?.asleep);
/** Several sweeps have passed. */
const sweeps = s => { const n = s.asked + 40; return until("the hub sweeps", () => s.asked >= n); };

// Rule 6: off unless brook turns it on (the default), and `only` limits it to the named sessions.
test("default is off; `only` lets just the named sessions sleep", async t => {
	const { configDefaults } = await import("../../../plugins/core/config.ts");
	assert.deepEqual(configDefaults().sleep, { on: false, minutes: 30, only: [] });
	const s = await setup(t, { sleep: { on: false, minutes: 30, only: [] } });
	const a = await s.pi("a-1"), b = await s.pi("b-1");
	await sweeps(s); assert.equal(a.asked + b.asked, 0);
	s.sleep = { on: true, minutes: 30, only: ["a-1"] };
	await asleep(s, "a-1"); await sweeps(s);
	assert.equal(b.asked, 0); assert.ok(!(await s.row("b-1")).asleep);
});

// Rule 1: any doubt = stay awake. A Pi that says it is busy, that was used within the limit, that says nothing (older code), a
// run's helper, a working or asking one is never even asked.
test("a session that may be working is not asked", async t => {
	const s = await setup(t), q = { id: "q", question: "Which?", options: [{ label: "A" }] };
	const ps = [await s.pi("job", { busy: "a job runs" }), await s.pi("used", { idleMin: 29 }), await s.pi("old", { says: false }), await s.pi("helper", { run: "r:1" }),
		await s.pi("turn", { busy: undefined }), await s.pi("asks", { question: q })];
	await ps[4].put({ busy: true });
	const before = ps[4].asked; await sweeps(s);
	assert.deepEqual(ps.map(p => p.asked), [0, 0, 0, 0, before, 0]);
});
// Rule 1: the process has the last word, and a refusal is not asked again at every sweep.
test("a refusal keeps it awake and is not repeated at once", async t => {
	const s = await setup(t), p = await s.pi("a-2", { refuses: true });
	await until("asked", () => p.asked); await sweeps(s);
	assert.equal(p.asked, 1); assert.ok(!(await s.row("a-2")).asleep);
});

// Rule 2: a session shown on a device does not sleep. Only a read that says so counts: scripts read every session.
test("open on a device: stays awake until that ends; a script's read does not count", async t => {
	const s = await setup(t); await s.hub.close(); await s.start({ openMs: 400 });
	const p = await s.pi("a-3"), from = Date.now(); let last = 0;
	const look = async () => { if (Date.now() - last > 100) { last = Date.now(); await s.call("/api/sessions/a-3?after=0&open=1"); } };
	await until("twice the time a look counts has passed", async () => { await look(); return Date.now() - from > 800; });
	assert.equal(p.asked, 0);
	await until("asleep, read by a script all the while", async () => { await s.call("/api/sessions/a-3?after=0"); return (await s.row("a-3"))?.asleep; });
});

// Rule 3: asleep is its own state: in the list and on the board, not among the stopped; a crash is stopped, not asleep.
test("asleep is listed in place; a crash is stopped", async t => {
	const s = await setup(t); await s.pi("a-4"); await asleep(s, "a-4");
	const crash = await s.pi("c-4", { idleMin: 0 }); crash.end();
	const board = await until("the crash is on the board", async () => { const b = (await s.call("/api/groups")).body; return b.stopped && b; });
	assert.deepEqual(board.stopped.map(r => r.id), ["c-4"]);
	assert.equal(board.sessions.find(x => x.id === "a-4").asleep, true);
	assert.equal((await s.row("a-4")).busy, false); assert.equal(await s.row("c-4"), undefined);
});

// Rule 4: opening it wakes it, once; a script's read or a hidden page does not.
test("opening wakes it once; other reads do not", async t => {
	const s = await setup(t); await s.pi("a-5"); await asleep(s, "a-5");
	assert.equal((await s.call("/api/sessions/a-5?after=0")).status, 404); await sweeps(s);
	assert.equal(s.launched.length, 0);
	const reads = [1, 2, 3].map(() => s.call("/api/sessions/a-5?after=0&open=1"));
	await until("started", () => s.launched.length); await s.pi("a-5", { idleMin: 0 });
	assert.deepEqual((await Promise.all(reads)).map(r => r.status), [200, 200, 200]);
	assert.equal(s.launched.length, 1); assert.ok(!(await s.row("a-5")).asleep);
});

// Rule 4: a message to a sleeping session wakes it and arrives exactly once, also when the page sends it again.
test("a message from the page wakes it and is delivered once", async t => {
	const s = await setup(t); await s.pi("a-6"); await asleep(s, "a-6");
	const say = () => s.call("/api/sessions/a-6/prompt", "POST", { text: "hello", cid: "cid-00000001" });
	assert.equal((await say()).status, 202); assert.equal((await say()).status, 202);
	await until("started", () => s.launched.length);
	const p = await s.pi("a-6", { idleMin: 0 });
	await until("delivered", () => p.got.length); assert.equal((await say()).status, 202); await sweeps(s);
	assert.deepEqual(p.got.map(m => m.text), ["hello"]); assert.equal(s.launched.length, 1);
});
// The page sends just as the process decides to go: the message stays with the hub and reaches the next process, once.
test("a message between the question and the sign-off is not lost", async t => {
	const s = await setup(t), p = await s.pi("a-14", { onLeave: () => s.call("/api/sessions/a-14/prompt", "POST", { text: "wait", cid: "cid-00000004" }) });
	await until("started again", () => s.launched.length); assert.deepEqual(p.got, []);
	const next = await s.pi("a-14", { idleMin: 0 }); await until("delivered", () => next.got.length); await sweeps(s);
	assert.deepEqual(next.got.map(m => m.text), ["wait"]); assert.equal(s.launched.length, 1);
});
// The process may still be ending when the message comes: it waits, then the session starts. Never two processes.
test("a message while its process is still ending starts it only after the end", async t => {
	const s = await setup(t), p = await s.pi("a-7"); p.lingers = true; await asleep(s, "a-7");
	assert.equal((await s.call("/api/sessions/a-7/prompt", "POST", { text: "now", cid: "cid-00000002" })).status, 202);
	await sweeps(s); assert.equal(s.launched.length, 0);
	kill(p.pid); await until("started", () => s.launched.length);
	const again = await s.pi("a-7", { idleMin: 0 });
	await until("delivered", () => again.got.length); assert.deepEqual(again.got.map(m => m.text), ["now"]);
});
// A plugin's message (4u) wakes it too; its quiet note does not.
test("a plugin's message wakes it, a quiet note does not", async t => {
	const s = await setup(t); await s.pi("a-8"); await asleep(s, "a-8");
	assert.equal(s.ctx.note("a-8", "fyi"), false); assert.equal(s.launched.length, 0);
	assert.equal(s.ctx.queue("a-8", "do it"), true); await until("started", () => s.launched.length);
	const p = await s.pi("a-8", { idleMin: 0 }); await until("delivered", () => p.got.length);
	assert.deepEqual(p.got.map(m => m.text), ["do it"]);
});
// A chat message from another session: the sender asks POST /api/resume, the one way to start a session.
test("two askers start it once, under its name", async t => {
	const s = await setup(t); await s.pi("a-9"); await asleep(s, "a-9");
	await until("its process ended", async () => (await s.call("/api/resume", "POST", { id: "a-9" })).status === 202);
	const read = s.call("/api/sessions/a-9?open=1"); await s.pi("a-9", { idleMin: 0 }); assert.ok([200, 503].includes((await read).status), "open, or: ask again"); await sweeps(s);
	assert.equal(s.launched.length, 1);
});
// Rule 4: its next due check wakes it.
test("a due check wakes it", async t => {
	const s = await setup(t); await s.pi("a-10", { due: Date.now() + 700 }); await asleep(s, "a-10");
	assert.equal(s.launched.length, 0); await until("started at its due time", () => s.launched.length);
});

// Rule 7: a hub restart (a release flip is one) keeps it asleep and wakeable, with its due time; "resume all" and the reopen
// after a Mac restart leave it asleep.
test("a hub restart keeps it asleep; nothing wakes all of them", async t => {
	// A slow runner needs over 1.5 s to get to the check below.
	const s = await setup(t), due = Date.now() + 3000; await s.pi("a-11", { due }); await asleep(s, "a-11");
	await until("not one to reopen", () => { const l = s.opened.at(-1); return l.quit.includes("a-11") && !l.open.includes("a-11"); });
	await s.hub.close(); await s.start();
	assert.equal((await s.row("a-11")).asleep, true);
	assert.deepEqual((await s.call("/api/resume", "POST", { all: true })).body.ids, []); await sweeps(s);
	assert.equal(s.launched.length, 0);
	await until("its due time came", () => Date.now() >= due); await until("its due check still wakes it", () => s.launched.length);
});
// Nothing hidden: one that cannot start is stopped, with the reason, and its message still waits.
test("a wake that fails says so on the stopped list", async t => {
	const s = await setup(t, { failing: true }); await s.pi("a-12"); await asleep(s, "a-12");
	await s.call("/api/sessions/a-12/prompt", "POST", { text: "hi", cid: "cid-00000003" });
	const row = await until("stopped with a reason", async () => (await s.call("/api/groups")).body.stopped?.[0]);
	assert.match(row.error, /no tmux/); assert.ok(!(await s.row("a-12"))?.asleep);
	s.failing = false; assert.equal((await s.call("/api/resume", "POST", { id: "a-12" })).status, 202);
	const p = await s.pi("a-12", { idleMin: 0 }); await until("delivered", () => p.got.length);
});
// Close and Delete work on a sleeping session without starting it; other actions need it awake.
test("Close takes a sleeping session off the list", async t => {
	const s = await setup(t); await s.pi("a-13"); await asleep(s, "a-13");
	assert.equal((await s.call("/api/sessions/a-13/action", "POST", { action: "compact" })).status, 409);
	assert.deepEqual(s.closed, []);
	await until("closed", async () => (await s.call("/api/sessions/a-13/action", "POST", { action: "close" })).status === 202);
	assert.deepEqual(s.closed, ["a-13"], "plugins hear it, or its chat name would stay taken");
	assert.equal(await s.row("a-13"), undefined); assert.equal(s.launched.length, 0);
});
