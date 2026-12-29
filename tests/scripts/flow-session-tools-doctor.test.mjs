// @area tools @speed commit
// brook 11-10: "make our whole repo easy to diagnose and fix; each part clear." A long-running session kept its old
// tool list after an upgrade (subagent missing) and /reload did not fix it; only a full restart did. Each session now
// publishes its active tool names (core/live-session.ts `tools`), and `npm run doctor` names any live session missing a
// default tool: "needs a full restart (/quit and reopen), not /reload".
import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { createJiti } from "jiti";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_TOOLS, sessionTools } from "../../scripts/doctor.mjs";

const jiti = createJiti(import.meta.url);

test("currentLiveSession publishes the session's active tool names", async () => {
	const { currentLiveSession } = await jiti.import("../../plugins/core/live-session.ts");
	const s = currentLiveSession({ events: { emit() {} }, getActiveTools: () => ["bash", "subagent"] }, false);
	assert.deepEqual(s.tools, ["bash", "subagent"]);
	assert.equal(currentLiveSession({ events: { emit() {} } }, false).tools, undefined, "no getActiveTools, no field");
});

async function fakeHub(sessions) {
	const s = createServer((req, res) => {
		if (req.headers.authorization !== "Bearer t") { res.statusCode = 401; return res.end("{}"); }
		const u = new URL(req.url, "http://x");
		if (u.pathname === "/api/sessions") return res.end(JSON.stringify(sessions.map(({ id, name }) => ({ id, name }))));
		const one = sessions.find(x => u.pathname === `/api/sessions/${encodeURIComponent(x.id)}`);
		res.end(JSON.stringify(one ? { cursor: 1, n: 0, changed: [], meta: { id: one.id, name: one.name, ...(one.tools ? { tools: one.tools } : {}) } } : {}));
	});
	await new Promise(r => s.listen(0, "127.0.0.1", r));
	return s;
}

test("doctor: a session missing a default tool is named with 'full restart, not /reload'", async () => {
	const s = await fakeHub([
		{ id: "a", name: "fresh", tools: [...DEFAULT_TOOLS, "pin"] },
		{ id: "b", name: "old-phi", tools: DEFAULT_TOOLS.filter(t => t !== "subagent") },
		{ id: "c", name: "older-plugin" },
	]);
	try {
		const r = await sessionTools({ port: s.address().port, token: "t" });
		assert.equal(r.ok, false);
		assert.match(r.msg, /old-phi is missing subagent; needs a full restart \(\/quit and reopen\), not \/reload/);
		assert.doesNotMatch(r.msg, /fresh/);
		assert.match(r.msg, /older-plugin runs Phi code older than this check/);
	} finally { s.close(); }
});

test("doctor: all sessions complete is OK; no hub or no token is not a problem here (the hub line says so)", async () => {
	const s = await fakeHub([{ id: "a", name: "fresh", tools: DEFAULT_TOOLS }]);
	try {
		const r = await sessionTools({ port: s.address().port, token: "t" });
		assert.equal(r.ok, true, r.msg);
		assert.match(r.msg, /OK \(1 sessions? have the default tools\)/);
	} finally { s.close(); }
	assert.equal((await sessionTools({ port: 1, token: "t" })).ok, true);
	assert.equal((await sessionTools({ port: 1, token: undefined })).ok, true);
});

// 2026-12-30: brook had switched question off under /tool, and the doctor told him to restart all 20 sessions.
test("doctor: a tool brook switched off is not missing; another one still is", async t => {
	const home = mkdtempSync(join(tmpdir(), "phi-doctor-")), db = new DatabaseSync(join(home, "phi.db"));
	db.exec("CREATE TABLE kv(key TEXT PRIMARY KEY, value TEXT, updated INTEGER)"); db.prepare("INSERT INTO kv VALUES ('tools', ?, 0)").run(JSON.stringify({ question: false, subagent: true })); db.close();
	const s = await fakeHub([{ id: "a", name: "fits", tools: DEFAULT_TOOLS.filter(x => x !== "question") }, { id: "b", name: "old-phi", tools: DEFAULT_TOOLS.filter(x => x !== "question" && x !== "subagent") }]);
	t.after(() => { s.close(); rmSync(home, { recursive: true, force: true }); });
	const r = await sessionTools({ port: s.address().port, token: "t", home });
	assert.equal(r.ok, false); assert.match(r.msg, /^old-phi is missing subagent;/); assert.doesNotMatch(r.msg, /fits|question/);
});
