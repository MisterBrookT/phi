// @area relay/pins @speed pr
// brook 2026-12-19 (tools, hub-stability): "never drop live sessions; keep the parent tree and order across stalls, /reload
// and hub restarts". Seen 23:26:58 -> 23:29:08: session `ml` stalled 2m10s under swap; the hub's stale sweep dropped it
// without looking at its pid, and its children kairos and mlschedule fell to the bottom of the sidebar until ml woke; the
// 22:59 hub restart did the same to all 14.
// Rule: a session whose Pi pid is alive is never dropped. Quiet for longer than staleMs it stays with `stale: true`, its row,
// parent, group and order unchanged, and clears on its next PUT. The tree (id, name, parent, role, cwd, pid, order) lives in
// phi.db kv `hub-sessions`, so a restarted hub starts with it (stale until each Pi PUTs). A /reload (same id, or a new id in
// the same pid) never orphans a child. Only a dead pid (or an explicit DELETE) drops a session; only then do its children
// leave its group. The sidebar draws a stale parent dim with its children still indented under it (v2, 1920).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-churn-")), runsDir = join(dir, "runs");
mkdirSync(runsDir);
process.env.STATE_EVENTS = join(dir, "events");
const { emit } = await import("../../../state/index.ts");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { groupsHub } = await import("../../../plugins/remote/hub/groups.ts");

const sleeper = () => Number(execFileSync("sh", ["-c", "sleep 600 >/dev/null 2>&1 & echo $!"], { encoding: "utf8" }).trim());
const pid = { P: sleeper(), A: sleeper(), B: sleeper() };
process.on("exit", () => { for (const p of Object.values(pid)) try { process.kill(p); } catch {} });
const ids = { P: "P-1", A: "A-1", B: "B-1" };
for (const k of ["P", "A", "B"]) emit("session", ids[k], "started", { fields: { pid: pid[k], name: k, cwd: "/w", ...(k !== "P" ? { parent: ids.P } : {}) } });

const STALE = 300, SWEEP = 50, token = "c".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const browser = process.env.CHURN_NO_BROWSER ? null : useBrowser();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let hub, base;
const start = async () => { hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: dir, termSocket: join(dir, "term.sock"), timing: { staleMs: STALE, sweepMs: SWEEP }, plugins: [groupsHub({ runsDir, phiHome: dir, tickMs: SWEEP })] }); base = `http://127.0.0.1:${hub.port}`; };
const put = (k, id = ids[k]) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: k, named: true, cwd: "/w", busy: false, messages: [], pid: pid[k], ...(k === "P" ? { role: "meta" } : { parent: ids.P }) }) });
const get = async path => (await fetch(`${base}${path}`, { headers })).json();

// Heartbeats: A and B always; P unless paused.
let pBeats = true;
const beat = setInterval(() => { if (!hub) return; void put("A").catch(() => {}); void put("B").catch(() => {}); if (pBeats) void put("P").catch(() => {}); }, 100);
// Every sweep: A and B sit in P's group, and the order (by name) never changes. `orphans` lists every bad sample.
let sampling = false, orphans = [];
const pIds = new Set([ids.P]); // P's ids so far: a sample taken across a /reload may name the old or the new one
const want = { board: "P,A,B", list: "" };
const sampler = setInterval(async () => {
	if (!sampling || !hub) return;
	try {
		const [b, list] = await Promise.all([get("/api/groups"), get("/api/sessions")]);
		const g = b.groups.find(x => pIds.has(x.id)), names = b.sessions.map(s => s.name).join(","), order = list.map(s => s.name).join(",");
		if (!g || !g.members.includes(ids.A) || !g.members.includes(ids.B)) orphans.push(`orphaned: groups ${JSON.stringify(b.groups)}`);
		if (names !== want.board) orphans.push(`board order ${names}`);
		if (want.list && order !== want.list) orphans.push(`list order ${order}`);
	} catch { /* a sample across a restart */ }
}, SWEEP);
test.after(async () => { clearInterval(beat); clearInterval(sampler); await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {}); await hub.close(); });
const noOrphans = what => { const seen = orphans; orphans = []; assert.deepEqual(seen.slice(0, 5), [], `${what}: no orphan or reorder at any sample`); };
const row = (list, k) => list.find(s => s.id === ids[k]);

test("(a) a stalled session whose pid lives stays, stale, its children under it in the same order; a PUT clears it", async () => {
	await start();
	await put("P"); await put("A"); await put("B");
	await sleep(4 * SWEEP);
	want.list = (await get("/api/sessions")).map(s => s.name).join(",");
	assert.equal(want.list.split(",").sort().join(","), "A,B,P");
	sampling = true; pBeats = false;
	await sleep(3.5 * STALE);
	const list = await get("/api/sessions");
	assert.ok(row(list, "P"), "P is still listed after 3x staleMs with its pid alive");
	assert.equal(row(list, "P").stale, true, "and marked stale");
	assert.ok(!row(list, "A").stale, "A beats: not stale");
	const b = await get("/api/groups");
	assert.equal(b.sessions.find(s => s.id === ids.P).stale, true, "the board says stale too");
	assert.deepEqual(b.sessions.filter(s => s.parent === ids.P).map(s => s.id).sort(), [ids.A, ids.B]);
	pBeats = true; await put("P"); await sleep(2 * SWEEP);
	assert.ok(!row(await get("/api/sessions"), "P").stale, "the next PUT clears stale");
	noOrphans("stall");
});

test("(b) /reload: same id, then a new id in the same pid: the tree and order hold at every sample", async () => {
	pBeats = false; await sleep(STALE * 1.5); // reloading: the old instance stopped, the new one not up yet
	pBeats = true; await put("P"); await sleep(4 * SWEEP);
	assert.ok(!row(await get("/api/sessions"), "P").stale);
	// No session file: the reloaded Pi registers under a new id in the same process.
	pBeats = false; await sleep(2 * SWEEP);
	const old = ids.P; ids.P = "P-2"; pIds.add(ids.P);
	await put("P"); pBeats = true;
	await sleep(6 * SWEEP);
	const list = await get("/api/sessions");
	assert.ok(!list.some(s => s.id === old), "the old id in the same pid is gone");
	assert.equal(list.map(s => s.name).join(","), want.list, "the new id takes the old one's place in the order");
	const b = await get("/api/groups");
	assert.deepEqual(b.groups.find(g => g.id === ids.P)?.members.sort(), [ids.A, ids.B], "A and B under the new id");
	noOrphans("reload");
});

test("(c) hub restart: the new hub has the tree at once (stale), live again after PUTs, same order", async () => {
	sampling = false; pBeats = false;
	const h = hub; hub = undefined; await h.close();
	await start();
	const list = await get("/api/sessions"), b = await get("/api/groups");
	assert.equal(list.map(s => s.name).join(","), want.list, "same rows in the same order before any PUT");
	assert.ok(list.every(s => s.stale === true), "restored rows are stale until their Pi PUTs");
	assert.deepEqual(b.groups.find(g => g.id === ids.P)?.members.sort(), [ids.A, ids.B], "the group is there at once");
	assert.equal(b.sessions.map(s => s.name).join(","), want.board);
	sampling = true; pBeats = true;
	await sleep(6 * SWEEP);
	assert.ok((await get("/api/sessions")).every(s => !s.stale), "live after PUTs");
	noOrphans("restart");
});

test("v2 1920: a stale parent's row is dim and its children stay indented under it", { timeout: 120000 }, async t => {
	emit("session", ids.P, "started", { fields: { pid: pid.P, name: "P", cwd: "/w" } });
	emit("session", "P-1", "ended", {});
	for (const k of ["A", "B"]) emit("session", ids[k], "started", { fields: { pid: pid[k], name: k, cwd: "/w", parent: ids.P } });
	const page = await newPage(t, { viewport: { width: 1920, height: 1080 }, colorScheme: "dark" }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	pBeats = false;
	await page.goto(`${base}/v2/#token=${token}`);
	await page.waitForFunction(id => document.querySelector(`#rows .row[data-session="${id}"].stale`), ids.P, { timeout: 30000 });
	const look = await page.evaluate(([p, a, b]) => {
		const r = id => document.querySelector(`#rows .row[data-session="${id}"]`);
		return { dim: Number(getComputedStyle(r(p)).opacity), depth: [p, a, b].map(id => Number(r(id).style.getPropertyValue("--depth"))), aStale: r(a).classList.contains("stale") };
	}, [ids.P, ids.A, ids.B]);
	assert.ok(look.dim < 1, `the stale parent is dim (opacity ${look.dim})`);
	assert.deepEqual(look.depth, [0, 1, 1], "A and B indent under P");
	assert.equal(look.aStale, false, "a live child is not dim");
	assert.deepEqual(errors, []);
	pBeats = true;
	noOrphans("browser");
});

test("(d) the parent's pid dies: dropped within a sweep, only then its children leave the group", async () => {
	await sleep(4 * SWEEP);
	sampling = false; pBeats = false;
	process.kill(pid.P);
	await sleep(4 * SWEEP);
	assert.ok(!row(await get("/api/sessions"), "P"), "a dead pid is dropped");
	const b = await get("/api/groups");
	assert.ok(!b.groups.some(g => g.members.includes(ids.A) || g.members.includes(ids.B)), "A and B are in no group now");
	// brook 12-21 (a dead session drawn as a phantom lead): a parent that is not live is dropped from the board.
	assert.deepEqual(b.sessions.filter(s => s.id === ids.A || s.id === ids.B).map(s => s.parent), [undefined, undefined], "P is gone, so no row names it");
});
