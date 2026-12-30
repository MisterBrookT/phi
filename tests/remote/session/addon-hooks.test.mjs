// @area relay/pins @speed commit
// 2026-12-30: an add-on asks for a session start, wake or end, or a workflow request, and phi's server does it. Rules: phi takes the
// job before it does anything, and does nothing when someone else has it; the start is claimed; an error's text is passed on.
import test from "node:test";
import assert from "node:assert/strict";
import { createEventBus } from "@earendil-works/pi-coding-agent";
import { claimStart } from "../../../plugins/core/start-claim.ts";
import { registerAddonHooks } from "../../../plugins/remote/session/addon-hooks.ts";

const json = (status, body) => new Response(JSON.stringify(body), { status });
function rig(answers) {
	const events = createEventBus(), asked = [];
	registerAddonHooks({ events }, async (path, init) => { asked.push([path, init?.method ?? "GET", init?.body && JSON.parse(init.body)]); const a = answers.shift(); if (a instanceof Error) throw a; return a; });
	const send = (name, fields, taken = false) => { let job; events.emit(name, { ...fields, answer: p => { if (taken) return false; job = p; return true; } }); return job; };
	return { asked, send, events };
}
let n = 0; const id = () => `00000000-0000-4000-8000-${String(process.pid * 100 + ++n).padStart(12, "0")}`;

test("start: the server gets every field, under one claim; a refusal is told as it is and frees the claim", async () => {
	const a = id(), b = id(), r = rig([json(202, {}), json(409, { error: "the folder has its session" })]);
	const fields = { cwd: "/w", name: "n", tmuxName: "t", prompt: "hi", parent: "", role: "plain" };
	const job = r.send("pix:session:start", { id: a, ...fields });
	assert.ok(job instanceof Promise, "taken before emit returns"); assert.equal(await job, undefined);
	const { cwd, ...rest } = fields; assert.deepEqual(r.asked, [["/api/launch", "POST", { id: a, path: cwd, ...rest }]]);
	assert.equal(claimStart(a), false);
	await assert.rejects(r.send("pix:session:start", { id: a, ...fields }), /already starting/); assert.equal(r.asked.length, 1);
	await assert.rejects(r.send("pix:session:start", { id: b, ...fields }), /^Error: the folder has its session$/);
	assert.equal(claimStart(b), true, "it may be tried again at once");
});

test("start: a lost answer is asked once more; still none keeps the claim and says that it may have started", async () => {
	const a = id(), b = id(), lost = new Error("fetch failed"), r = rig([lost, json(202, {}), lost, lost]);
	await r.send("pix:session:start", { id: a, cwd: "/w" }); assert.equal(r.asked.length, 2);
	await assert.rejects(r.send("pix:session:start", { id: b, cwd: "/w" }), /may have started/); assert.equal(claimStart(b), false);
});

test("wake, end and workflows go to the server; a workflow's own refusal is an answer, not an error", async () => {
	const a = id(), r = rig([json(202, {}), json(202, {}), json(200, []), json(400, { error: "no such workflow" })]);
	await r.send("pix:session:wake", { id: a, cwd: "/w", name: "n" }); await r.send("pix:session:end", { id: a, name: "n" });
	assert.deepEqual(await r.send("pix:workflows:request", { path: "/api/agents/runs" }), { status: 200, body: [] });
	assert.deepEqual(await r.send("pix:workflows:request", { path: "/api/agents/runs", body: { workflow: "x" } }), { status: 400, body: { error: "no such workflow" } });
	assert.deepEqual(r.asked, [["/api/resume", "POST", { id: a }], [`/api/sessions/${a}/action`, "POST", { action: "close" }], ["/api/agents/runs", "GET", undefined], ["/api/agents/runs", "POST", { workflow: "x" }]]);
});

test("nothing is done when someone else has the job, for a bad id or path, or for restart", async () => {
	const r = rig([]), a = id();
	assert.equal(r.send("pix:session:start", { id: a, cwd: "/w" }, true), undefined); await new Promise(ok => setImmediate(ok));
	assert.equal(claimStart(a), true);
	for (const path of ["/api/mac", "/api/agents/../mac", undefined]) await assert.rejects(r.send("pix:workflows:request", { path }), /not a workflow request/);
	await assert.rejects(r.send("pix:session:end", { id: "../x" }), /not a session id/);
	assert.equal(r.send("pix:session:restart", { id: a }), undefined);
	r.events.emit("pix:session:wake", { id: a }); assert.deepEqual(r.asked, []);
});
