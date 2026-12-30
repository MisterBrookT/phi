// @area relay/pins @speed pr
// 2026-12-30: an add-on's session events are done by phi's server (session/addon-hooks.ts). Rule, with the real server: a start
// keeps its id, name, tmux name, first message, parent and role; a wake brings a stopped session back under its name; an end
// tells that session to close; the server's refusal is the error the add-on shows.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createEventBus } from "@earendil-works/pi-coding-agent";
import { tempDir } from "../../helpers/temp-dir.mjs";

const dir = realpathSync(tempDir("phi-addon-hooks-")), sessionsDir = join(dir, "sessions"), work = join(dir, "work");
mkdirSync(join(sessionsDir, "w"), { recursive: true }); mkdirSync(work);
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { registerAddonHooks } = await import("../../../plugins/remote/session/addon-hooks.ts");
const token = "c".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, launched = [];
const OLD = "00000000-0000-4000-8000-0000000000a1", NEW = "00000000-0000-4000-8000-0000000000a2";
writeFileSync(join(sessionsDir, "w", `2026-12-30T00-00-00-000Z_${OLD}.jsonl`), JSON.stringify({ type: "session", version: 3, id: OLD, timestamp: "2026-12-30T00:00:00.000Z", cwd: work }) + "\n");
const hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: dir, home: dir, sessionsDir, termSocket: join(dir, "term.sock"), timing: { staleMs: 60_000, sweepMs: 50 }, perFolder: () => 0, stopped: { panes: async () => [] }, launch: async (...a) => { launched.push(a); } });
const old = spawn("sleep", ["600"], { stdio: "ignore" });
test.after(() => { old.kill(); return hub.close(); });
const base = `http://127.0.0.1:${hub.port}`, events = createEventBus();
registerAddonHooks({ events }, (path, init = {}) => fetch(base + path, { ...init, headers }));
const send = (name, fields) => { let job; events.emit(name, { ...fields, answer: p => { job = p; return true; } }); return job; };
const put = id => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: "old one", named: true, cwd: work, busy: false, messages: [], pid: old.pid }) });

test("start: every field reaches the launch; a folder the server refuses is the error", async () => {
	await send("pix:session:start", { id: NEW, cwd: work, name: "news", tmuxName: "news-t", prompt: "begin", parent: OLD, role: "meta" });
	assert.equal(launched.length, 1); const [cwd, , first] = launched.pop();
	assert.equal(cwd, work); assert.deepEqual({ id: first.sessionId, name: first.name, tmux: first.tmuxName, prompt: first.prompt, env: first.env }, { id: NEW, name: "news", tmux: "news-t", prompt: "begin", env: { PI_SESSION_ID: OLD, PHI_AGENT: "meta" } });
	await assert.rejects(send("pix:session:start", { id: "00000000-0000-4000-8000-0000000000a3", cwd: "/", name: "x" }), /choose a folder/);
});

test("end tells that session to close; a wake starts a stopped one under its name, a running one is refused", async () => {
	assert.ok((await put(OLD)).ok);
	const poll = fetch(`${base}/agent/${OLD}/next`, { headers }).then(r => r.json());
	await send("pix:session:end", { id: OLD, name: "old one" });
	assert.ok(JSON.stringify(await poll).includes('"close"'));
	await assert.rejects(send("pix:session:wake", { id: OLD, cwd: work, name: "old one" }), /running|live|open/i);
	const ended = once(old, "exit"); old.kill(); await ended;
	await fetch(`${base}/agent/${OLD}`, { method: "DELETE", headers });
	await send("pix:session:wake", { id: OLD, cwd: work, name: "old one" });
	assert.equal(launched.length, 1); assert.equal(launched[0][0], work); assert.match(launched[0][1] ?? "", new RegExp(OLD));
});
