// @area ui-phone @speed pr
// brook 12-19: "Page model picker (Ctrl+L, Mac and phone): same three tabs, same file." 12-25: the page part lives in phi and
// pi-x's command owns the file. Rule: the hub runs that command for a live session only; a slow answer comes back as
// {pending} well inside the relay's 15 s and is fetched later; a refusal keeps the command's own words; a save cut off by the
// time limit is {unsure}, never "not saved"; without the command the row is not offered.
// brook 2026-12-28 (one short model menu): the first question also answers the roles' models, a family as the model it means now.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fakeModelRoles } from "../../helpers/fake-model-roles.mjs";
import { modelRolesHub, modelRolesRelayAllowed } from "../../../plugins/remote/hub/model-roles.ts";

const dir = mkdtempSync(join(tmpdir(), "mr-")), fake = fakeModelRoles(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const hub = (o = {}) => { const h = modelRolesHub(o)({ liveSessions: () => [{ id: "s1" }] }); return (method, path, body) => h.route(method, "/api/model-roles" + path, async () => body); };
const finish = async (call, r) => { for (let n = 0; r.body.pending && n < 200; n++) r = await call("GET", "/run/" + r.body.pending); return r; };
const neon = [{ provider: "phi-codex", id: "gpt-6.3-astra", thinking: "high" }];
test.beforeEach(() => { process.env.PHI_PACKAGES = dir; fake.reset(); });

test("without the command it is not offered and nothing runs; with it, the roles' models come along", async () => {
	const call = hub();
	assert.deepEqual((await call("GET", "")).body, { available: true, models: ["phi-anthropic/claude-opus-5-5", "phi-codex/gpt-6.3-astra", "antigravity-acp/gemini-4-neon"] });
	assert.deepEqual(fake.calls().map(c => c.verb), ["read"]); fake.reset();
	process.env.PHI_PACKAGES = "";
	assert.deepEqual((await call("GET", "")).body, { available: false });
	assert.equal((await call("GET", "/s1")).status, 404);
	assert.deepEqual(fake.calls(), []);
});

test("read and save go through the command for a live session; reads at the same time share one run", async () => {
	const call = hub(), [a, b] = await Promise.all([call("GET", "/s1"), call("GET", "/s1")]);
	assert.equal(a.status, 200); assert.deepEqual(a.body, b.body);
	assert.deepEqual(a.body.roles.worker.map(m => m.signedIn), [true, true, false]);
	assert.deepEqual(fake.calls().map(c => [c.verb, c.session]), [["read", "s1"]]);
	const saved = await call("POST", "/s1", { role: "worker", list: neon });
	assert.equal(saved.status, 200); assert.deepEqual(fake.roles().worker, neon);
	assert.deepEqual((await call("GET", "/s1")).body.roles.worker.map(m => m.id), ["gpt-6.3-astra"], "a read after a save is a new one");
	assert.equal((await call("POST", "/s1", { role: "worker", list: null })).body.auto.includes("worker"), true, "null = the default list");
	assert.equal((await call("GET", "/gone")).status, 404); assert.equal((await call("POST", "/gone", { role: "worker", list: null })).status, 404);
});

test("a slow answer is pending first, then fetched by its run; the command ran once", async () => {
	fake.mode({ readMs: 700 });
	const call = hub({ answerMs: 50 }), first = await call("GET", "/s1");
	assert.ok(first.body.pending, "answered before the command did");
	assert.ok((await finish(call, first)).body.roles.worker);
	assert.equal(fake.calls().length, 1);
	assert.equal((await call("GET", "/run/nothing")).status, 404);
});

test("a refusal keeps its words, bad input never reaches the command, a crash is an error", async () => {
	const call = hub(), refused = await call("POST", "/s1", { role: "worker", list: [{ provider: "refused", id: "x" }] });
	assert.deepEqual(refused, { status: 400, body: { error: "refused/x is outside the available Pi model scope" } });
	const n = fake.calls().length;
	for (const bad of [{ role: "../x", list: null }, { role: "--list", list: null }, { role: "worker" }, undefined]) assert.equal((await call("POST", "/s1", bad)).status, 400);
	assert.equal(fake.calls().length, n);
	fake.mode({ crash: true });
	assert.equal((await call("GET", "/s1")).status, 502);
	fake.mode({});
	assert.equal((await call("GET", "/s1")).status, 200, "a failed read is not kept");
});

test("a save cut off by the time limit may have been written: unsure, and the next read shows it", async () => {
	const call = hub({ limitMs: 3000 });
	fake.mode({ hangAfterSave: true });
	assert.deepEqual((await call("POST", "/s1", { role: "worker", list: neon })).body, { unsure: true });
	fake.mode({});
	assert.deepEqual((await call("GET", "/s1")).body.roles.worker.map(m => m.id), ["gpt-6.3-astra"]);
});

test("the phone may use every route", () => {
	for (const [method, path] of [["GET", ""], ["GET", "/s1"], ["GET", "/run/abc"], ["POST", "/s1"]]) assert.ok(modelRolesRelayAllowed("/api/model-roles" + path, method), method + path);
	assert.equal(modelRolesRelayAllowed("/api/model-roles", "POST"), false);
});
