// @area ui-phone @speed pr
// brook 11-25 (CHANGELOG 11-25 workspace): "The phone page gains a per-session inspector (helpers and cron jobs) and tabs in the main
// area." "Tap a helper: a chat tab opens with that helper's conversation (read-only)." "Tap a cron job: a terminal tab opens
// with its log, following the output while it runs." "Mac side stores nothing new: ... the hub only reads them."
import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { inspectorHelpers } from "../../../plugins/remote/session/remote-helpers.ts";
import { relayAllowed } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";

const rec = (message, ts) => JSON.stringify({ version: 1, recordType: "message", runId: "r1", agent: "worker", ts, message });

async function rig(t) {
	const d = mkdtempSync(join(tmpdir(), "ws-")), token = "w".repeat(32);
	const art = join(d, "subagent-artifacts"); mkdirSync(art);
	const helpers = inspectorHelpers([{ runId: "r1", agent: "worker", task: "fix the relay", line: "worker  fix the relay  1m2s", running: true, startedAt: 5 }, { agent: "no run id", task: "" }, { runId: "r2", agent: "scout", task: "gone", running: false, endedAt: 9 }], join(d, "s.jsonl"));
	writeFileSync(helpers[0].transcript, [
		JSON.stringify({ recordType: "message", message: { role: "system", content: "secret system prompt" } }),
		rec({ role: "user", content: [{ type: "text", text: "Fix the relay" }] }, 1),
		JSON.stringify({ recordType: "tool_start", toolName: "bash" }),
		rec({ role: "assistant", content: [{ type: "text", text: "Looking" }, { type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } }] }, 2),
		rec({ role: "toolResult", toolCallId: "c1", toolName: "bash", content: [{ type: "text", text: "a.ts" }] }, 3),
	].join("\n") + "\n");
	const log = join(d, "pi-bash-1.log"); writeFileSync(log, "line 1\nline 2\n");
	const hub = await startRemoteHub({ token, port: 0, home: d });
	t.after(() => hub.close().catch(() => {}));
	const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const put = jobList => fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "s1", cwd: d, busy: true, messages: [], helpers, jobList }) });
	const get = async p => { const r = await fetch(base + p, { headers: h }); return { status: r.status, body: await r.json() }; };
	return { d, art, helpers, log, put, get };
}

test("the snapshot carries helpers (run id, agent, line) and jobs; phones never see Mac paths or log text", async t => {
	const r = await rig(t);
	assert.deepEqual(r.helpers.map(x => x.id), ["r1", "r2"], "rows without a run id cannot open a transcript and are left out");
	assert.match(r.helpers[0].transcript, /subagent-artifacts\/r1_worker_transcript\.jsonl$/);
	await r.put([{ id: "1", command: "npm test", label: "npm", state: "running", started: 10, last: "ok 3", fullOutputPath: r.log, tail: "line 1" }]);
	const { body } = await r.get("/api/sessions/s1?after=0");
	assert.deepEqual(body.meta.helpers.map(x => [x.id, x.agent, x.line, x.running]), [["r1", "worker", "worker  fix the relay  1m2s", true], ["r2", "scout", "scout  gone", false]]);
	assert.deepEqual(body.meta.jobList, [{ id: "1", command: "npm test", label: "npm", state: "running", started: 10, last: "ok 3" }]);
	assert.doesNotMatch(JSON.stringify(body), /subagent-artifacts|pi-bash-1\.log/);
});

test("helper route: the transcript as chat messages, read-only; a missing transcript says so", async t => {
	const r = await rig(t);
	await r.put([]);
	const { status, body } = await r.get("/api/sessions/s1/helper/r1");
	assert.equal(status, 200);
	assert.equal(body.agent, "worker"); assert.equal(body.running, true);
	assert.deepEqual(body.messages.map(m => m.role), ["user", "assistant"], "system prompt records are not shown");
	assert.equal(body.messages[1].tools[0].output, "a.ts", "tool results pair with their calls like the main chat");
	assert.equal((await r.get("/api/sessions/s1/helper/r2")).body.missing, true);
	assert.equal((await r.get("/api/sessions/s1/helper/nope")).status, 404);
});

test("job route: log by byte offset, follows appends; exit code carried; falls back to the in-memory output", async t => {
	const r = await rig(t);
	await r.put([{ id: "1", command: "npm test", state: "running", started: 1, fullOutputPath: r.log }, { id: "2", command: "ls", state: "failed", exit: 2, started: 1, tail: "boom" }]);
	const a = (await r.get("/api/sessions/s1/job/1")).body;
	assert.equal(a.text, "line 1\nline 2\n"); assert.equal(a.reset, true); assert.equal(a.next, 14);
	appendFileSync(r.log, "line 3\n");
	const b = (await r.get(`/api/sessions/s1/job/1?from=${a.next}`)).body;
	assert.deepEqual([b.text, b.reset, b.next], ["line 3\n", false, 21]);
	const c = (await r.get("/api/sessions/s1/job/2")).body;
	assert.deepEqual([c.text, c.exit, c.state], ["boom", 2, "failed"]);
	assert.equal((await r.get("/api/sessions/s1/job/9")).status, 404);
});

test("the relay passes the two read routes", () => {
	assert.ok(relayAllowed("/api/sessions/s1/helper/9acdc3ba-d86a", "GET"));
	assert.ok(relayAllowed("/api/sessions/s1/job/3", "GET"));
	assert.ok(!relayAllowed("/api/sessions/s1/job/3", "POST"));
});
