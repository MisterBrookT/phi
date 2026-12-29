// @area chat @speed pr
// brook 2026-12-30 (via pix): "one session per folder may cover his own new chats too". `sessions.perFolder` in config.json.
// Rules: a start in a folder that has its sessions is refused and names the one there, for every door (POST /api/launch); asleep and
// just starting ones count, subagents and a Pi started by typing alone do not; two at once do not both pass; what did not start gives
// its place back; 0 = no limit; the page offers to open the session that is there and keeps the text.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { folderLimit } from "../../../plugins/remote/hub/per-folder.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

useBrowser();
const token = "f".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const ID = n => `0b7c2f0e-6d5a-4a53-9f0a-3f6f0c1f2a${String(n).padStart(2, "0")}`;
async function rig(t, limit = 1) {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "per-"))), launched = [], set = { limit, fail: "" };
	for (const d of ["alpha", "beta", "phi"]) mkdirSync(join(home, d));
	const hub = await startRemoteHub({ token, port: 0, home, phiHome: join(home, "phi"), sessionsDir: join(home, "saved"), transports: [], plugins: [], stopped: { panes: async () => [] }, perFolder: () => set.limit,
		launch: async (cwd, _s, first) => { if (set.fail) throw new Error(set.fail); launched.push({ cwd, ...first }); } });
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	const call = async (method, path, body) => { const r = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => undefined) }; };
	return { home, launched, set, base, launch: (n, dir = "alpha", more = {}) => call("POST", "/api/launch", { id: ID(n), path: join(home, dir), prompt: "hi", ...more }),
		join: (n, name, dir = "alpha", more = {}) => call("PUT", `/agent/${ID(n)}`, { name, named: true, pid: process.pid, cwd: join(home, dir), busy: false, messages: [], ...more }), call };
}

test("a folder with a session refuses another start and names it; another folder and no limit start", async t => {
	const r = await rig(t); await r.join(1, "first");
	assert.deepEqual(await r.launch(2), { status: 409, body: { error: "alpha already has a session: first.", session: { id: ID(1), name: "first" } } });
	symlinkSync(join(r.home, "alpha"), join(r.home, "link")); assert.equal((await r.launch(2, "link")).status, 409, "the same folder by another name");
	assert.equal((await r.launch(3, "beta")).status, 202); r.set.limit = 0; assert.equal((await r.launch(2)).status, 202);
	assert.deepEqual(r.launched.map(l => l.sessionId), [ID(3), ID(2)]);
});

test("two at once: one starts; asked again it keeps its place; a failed start gives it back", async t => {
	const r = await rig(t), both = await Promise.all([r.launch(1), r.launch(2)]);
	assert.deepEqual(both.map(x => x.status).sort(), [202, 409]);
	const [won, lost] = both[0].status === 202 ? [1, 2] : [2, 1];
	assert.equal((await r.launch(won)).status, 202); assert.equal((await r.launch(lost)).body.session.id, ID(won));
	r.set.fail = "no tmux"; assert.equal((await r.launch(5, "beta")).status, 500); r.set.fail = ""; assert.equal((await r.launch(6, "beta")).status, 202);
});

test("a subagent and a Pi started by typing alone take no place", async t => {
	const r = await rig(t); await r.join(1, "helper", "alpha", { run: "run-1", parent: ID(9) });
	assert.equal((await r.launch(2, "alpha", { prompt: undefined, warm: true })).status, 202);
	assert.equal((await r.launch(3)).status, 202);
	assert.equal((await r.launch(4, "alpha", { prompt: undefined, warm: true })).status, 409, "nothing starts by typing in a full folder");
});

test("asleep, waking and starting sessions count; one that never joined is forgotten after a minute", () => {
	const dir = realpathSync(tmpdir()), rows = [{ id: "z", name: "sleeper", cwd: dir }], f = folderLimit({ limit: () => 1, rows: () => rows });
	assert.equal(f.take("a", dir, "a", 0).session.name, "sleeper"); rows.length = 0;
	assert.equal(f.take("a", dir, "a", 0), undefined); assert.equal(f.take("b", dir, "b", 30_000).session.name, "a"); assert.equal(f.take("b", dir, "b", 61_000), undefined);
});

test("session start says name, tmux name, parent and role; a wrong one starts nothing", async t => {
	const r = await rig(t); assert.equal((await r.launch(1, "alpha", { name: "news", tmuxName: "news", parent: ID(9), role: "meta" })).status, 202);
	const { cwd, model, ...l } = r.launched[0]; assert.deepEqual(l, { name: "news", tmuxName: "news", env: { PI_SESSION_ID: ID(9), PHI_AGENT: "meta" }, prompt: "hi", sessionId: ID(1) });
	assert.equal((await r.launch(2)).body.error, "alpha already has a session: news.", "by its name, before it is in the list");
	assert.equal((await r.launch(3, "beta", { parent: "", role: "desk" })).status, 202); assert.deepEqual(r.launched[1].env, { PI_SESSION_ID: "", PHI_AGENT: "desk" });
	for (const bad of [{ role: "boss" }, { tmuxName: "a.b" }, { name: "" }, { parent: "a b" }]) assert.equal((await r.launch(4, "beta", bad)).status, 400, JSON.stringify(bad));
	assert.equal(r.launched.length, 2);
});

for (const width of [402, 1180, 1920]) test(`page ${width}: a full folder says so, keeps the text and opens the session there`, async t => {
	const r = await rig(t); await r.join(1, "first");
	const page = await newPage(t, { viewport: { width, height: 860 } }); page.setDefaultTimeout(6000);
	await page.addInitScript(p => { localStorage.phiLastFolder ??= p; }, join(r.home, "alpha"));
	await page.goto(`${r.base}/#token=${token}`); await page.waitForFunction(() => sessionsLoaded); await page.evaluate(() => newSession());
	await page.locator("#input").fill("my question"); await page.evaluate(() => $("form").requestSubmit());
	const why = page.locator(".nc-there"); await why.waitFor(); assert.match(await why.textContent(), /^alpha already has a session: first\.\s*Open first$/);
	assert.equal(await page.locator("#input").inputValue(), "my question"); assert.equal(r.launched.length, 0);
	await page.evaluate(p => setNew("path", p), join(r.home, "beta")); assert.equal(await why.count(), 0, "another folder: no reason any more");
	await page.evaluate(p => setNew("path", p), join(r.home, "alpha")); await page.evaluate(() => $("form").requestSubmit()); await why.waitFor();
	await why.getByRole("button", { name: "Open first" }).click(); await page.waitForFunction(id => active === id && !newChat, ID(1));
	await page.evaluate(() => newSession()); assert.equal(await page.locator("#input").inputValue(), "my question", "the text waits in New session");
});
