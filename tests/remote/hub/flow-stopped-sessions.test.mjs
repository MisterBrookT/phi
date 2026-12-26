// @area relay/pins @speed pr
// tools 2026-12-24: the tmux server died and 14 sessions left the sidebar. Rule: a session that ends without a close on
// purpose stays on the board as `stopped` (not in the live list), also after a hub restart, and POST /api/resume brings it
// back once, under its old name and parent. DELETE ?closed=1 and /api/stopped/remove take it off.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
const dir = mkdtempSync(join(tmpdir(), "phi-stopped-")), runsDir = join(dir, "runs"), sessionsDir = join(dir, "sessions");
mkdirSync(runsDir); mkdirSync(join(sessionsDir, "w"), { recursive: true });
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { groupsHub } = await import("../../../plugins/remote/hub/groups.ts");
const pids = [];
const sleeper = () => { const p = Number(execFileSync("sh", ["-c", "sleep 600 >/dev/null 2>&1 & echo $!"], { encoding: "utf8" }).trim()); pids.push(p); return p; };
const kill = p => { try { process.kill(p); } catch {} };
process.on("exit", () => pids.forEach(kill));
for (const id of ["P-1", "A-1", "B-1"]) writeFileSync(join(sessionsDir, "w", `2026-12-24T00-00-00-000Z_${id}.jsonl`), JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-24T00:00:00.000Z", cwd: dir }) + "\n");
const token = "c".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, launched = [];
let hub, base;
const start = async (sweepMs = 50) => { hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: dir, sessionsDir, termSocket: join(dir, "term.sock"), timing: { staleMs: 300, sweepMs }, stopped: { panes: async () => [], running: () => new Set(), launchedAt: () => 0, launching() {}, registerMs: 1500 }, launch: async (...a) => { launched.push(a); }, plugins: [groupsHub({ runsDir, phiHome: dir, tickMs: 50 })] }); base = `http://127.0.0.1:${hub.port}`; };
const put = (id, pid, parent) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: id[0], named: true, cwd: dir, busy: false, messages: [], pid, ...(parent ? { parent } : {}) }) });
const get = async path => (await fetch(base + path, { headers })).json();
const post = (path, body) => fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) });
const stopped = async () => (await get("/api/groups")).stopped ?? [];
const until = async (what, f) => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 30)); } assert.fail(what); };
test.after(() => hub.close());

test("a session whose Pi died is stopped, not live, and survives a hub restart; a close on purpose is gone", async () => {
	await start();
	const p = sleeper(), a = sleeper(), b = sleeper();
	await put("P-1", p); await put("A-1", a, "P-1"); await put("B-1", b);
	await fetch(`${base}/agent/B-1?closed=1`, { method: "DELETE", headers }); kill(b);
	await fetch(`${base}/agent/A-1`, { method: "DELETE", headers }); kill(a); // what a signal does today
	await until("A is stopped", async () => (await stopped()).length === 1);
	const [row] = await stopped();
	assert.deepEqual([row.id, row.name, row.parent], ["A-1", "A", "P-1"]);
	assert.ok(!(await get("/api/sessions")).some(s => s.id === "A-1"), "never in the live list");
	await hub.close(); kill(p); await start();
	await until("both are stopped", async () => (await stopped()).length === 2);
});

test("resume starts it once under its name and parent, and it leaves the list when it registers", async () => {
	const [one, two] = await Promise.all([post("/api/resume", { id: "A-1" }), post("/api/resume", { id: "A-1" })]);
	assert.deepEqual([one.status, two.status].sort(), [202, 409]);
	assert.equal(launched.length, 1);
	assert.deepEqual(launched[0][2], { tmuxName: "A", env: { PI_SESSION_ID: "P-1" } });
	assert.equal((await stopped()).find(r => r.id === "A-1").starting, true);
	await put("A-1", sleeper(), "P-1");
	assert.deepEqual((await stopped()).map(r => r.id), ["P-1"]);
	assert.equal((await post("/api/resume", { id: "A-1" })).status, 409, "a live session is never started twice");
	assert.equal(launched.length, 1);
});

test("one that never registers says why, and can be removed", async () => {
	assert.equal((await post("/api/resume", { all: true })).status, 202);
	await until("the reason shows", async () => (await stopped())[0]?.error && !(await stopped())[0].starting);
	assert.equal((await post("/api/stopped/remove", { id: "P-1" })).status, 200);
	assert.deepEqual(await stopped(), []);
});

test("delete removes the chat file only when asked, only for a stopped session, and never one named after another id", async () => {
	const file = id => join(sessionsDir, "w", `2026-12-24T00-00-00-000Z_${id}.jsonl`), pid = sleeper();
	await put("B-1", pid);
	assert.equal((await post("/api/stopped/remove", { id: "B-1", file: true })).status, 404, "a live session is not on the list");
	assert.ok(existsSync(file("B-1")));
	kill(pid);
	await until("B is stopped", async () => (await stopped()).some(r => r.id === "B-1"));
	assert.equal((await post("/api/stopped/remove", { id: "B-1", file: true })).status, 200);
	assert.ok(!existsSync(file("B-1")) && existsSync(file("A-1")));
	assert.ok(!(await stopped()).some(r => r.id === "B-1"));
});

// Issue #398 (2026-12-26): a session resumed within the 5 s between two sweeps started without its name and lead, for good.
// Rule: Resume right after a session's end keeps both, by id and by its file, before any sweep has run.
test("resume right after the end, before the next sweep, keeps the name and the lead", async () => {
	await hub.close(); await start(600_000);
	const path = join(sessionsDir, "w", "2026-12-24T00-00-00-000Z_A-1.jsonl");
	appendFileSync(path, JSON.stringify({ type: "message", message: { role: "user", content: "hi" } }) + "\n"); // only a chat with a message opens by its file
	for (const by of [{ id: "A-1" }, { path }]) {
		const pid = sleeper(); launched.length = 0;
		await put("A-1", pid, "P-1");
		await fetch(`${base}/agent/A-1`, { method: "DELETE", headers }); // the Pi signs off while its process still ends
		assert.equal((await post("/api/resume", by)).status, 409, "not while its process runs");
		kill(pid); await until("its process ended", async () => { try { process.kill(pid, 0); return false; } catch { return true; } });
		assert.deepEqual((await stopped()).filter(r => r.id === "A-1"), [], "no sweep yet: it is not on the list");
		assert.equal((await post("/api/resume", by)).status, 202);
		assert.deepEqual(launched.map(l => l[2]), [{ tmuxName: "A", env: { PI_SESSION_ID: "P-1" } }]);
	}
});
