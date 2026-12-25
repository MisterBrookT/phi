// @area ui-phone @speed pr
// @passes-on-base 2026-12-26 flake fix: the slow list is held back until the paint instead of a 1.4 s limit; same rule
// brook 11-25 (approved the one-cursor protocol): "The phone gets a session through ONE request: 'messages after N'.
// Opening is after=0, and reconnect or catch-up is after=<last seen cursor>." Live updates are a small
// "session X now at cursor M" nudge; no patch/base/keep and no open-again fallback. Phone cache: one per session,
// keyed by session + cursor, LRU-capped; open paints the cached copy at once, then asks "after cursor".
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const msgs = (tag, n) => Array.from({ length: n }, (_, i) => ({ id: `${tag}${i}`, role: i % 2 ? "assistant" : "user", text: `${tag} message ${i}` }));

async function hubWith(t) {
	const d = mkdtempSync(join(tmpdir(), "cursor-")), token = "c".repeat(32);
	const hub = await startRemoteHub({ token, port: 0, home: d });
	t.after(() => hub.close().catch(() => {}));
	const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const put = (id, messages, extra = {}) => fetch(`${base}/agent/${id}`, { method: "PUT", headers: h, body: JSON.stringify({ name: id, named: true, cwd: d, busy: false, messages, ...extra }) });
	const get = async path => (await fetch(base + path, { headers: h })).json();
	return { base, token, put, get, d };
}

test("hub: after=0 opens, after=<cursor> returns only what changed, a heartbeat moves nothing, live is a small cursor nudge", async t => {
	const { base, token, put, get } = await hubWith(t);
	await put("s1", msgs("a", 6));
	const open = await get("/api/sessions/s1?after=0");
	assert.equal(open.reset, true);
	assert.equal(open.n, 6);
	assert.deepEqual(open.changed.map(([i]) => i), [0, 1, 2, 3, 4, 5]);
	assert.equal(open.meta.name, "s1");
	assert.ok(Number.isInteger(open.cursor) && open.cursor > 0);
	const ctrl = new AbortController(); t.after(() => ctrl.abort());
	const res = await fetch(`${base}/api/events?token=${token}`, { signal: ctrl.signal });
	const reader = res.body.getReader(), dec = new TextDecoder(); let text = "";
	const pump = (async () => { try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += dec.decode(value); } } catch {} })();
	await new Promise(r => setTimeout(r, 100)); text = "";
	await put("s1", msgs("a", 6)); await new Promise(r => setTimeout(r, 100));
	assert.doesNotMatch(text, /event: (cursor|session)/, "an unchanged heartbeat nudges nobody");
	// A gap: three changes while the phone was away (one edit in place, two new messages).
	const next = msgs("a", 8); next[5] = { ...next[5], text: "edited" };
	await put("s1", msgs("a", 7)); await put("s1", next); await new Promise(r => setTimeout(r, 100));
	const nudge = text.split("\n\n").filter(b => b.startsWith("event: cursor")).map(b => JSON.parse(b.split("data: ")[1])).at(-1);
	assert.equal(nudge.id, "s1"); assert.ok(nudge.cursor > open.cursor);
	assert.deepEqual(Object.keys(nudge).sort(), ["cursor", "id"], "the nudge carries no messages");
	assert.doesNotMatch(text, /event: session(Patch)?\n/, "no session or sessionPatch events any more");
	const caught = await get(`/api/sessions/s1?after=${open.cursor}`);
	assert.equal(caught.reset, undefined);
	assert.deepEqual(caught.changed.map(([i, m]) => [i, m.text]), [[5, "edited"], [6, "a message 6"], [7, "a message 7"]], "only the missed messages");
	assert.equal(caught.meta, undefined, "meta unchanged since the cursor: not sent");
	assert.equal(caught.cursor, nudge.cursor);
	const none = await get(`/api/sessions/s1?after=${caught.cursor}`);
	assert.deepEqual(none.changed, []);
	// A cursor this hub never issued (hub restarted, other Mac) gets a fresh open.
	assert.equal((await get(`/api/sessions/s1?after=${caught.cursor + 1000}`)).reset, true);
	ctrl.abort(); await pump;
});

test("phone: cache per session keyed by cursor; switching paints the cached copy at once and asks only 'after cursor'", async t => {
	const { chromium } = await import("playwright");
	const { base, token, put } = await hubWith(t);
	await put("s1", msgs("one", 6)); await put("s2", msgs("two", 6));
	const browser = await chromium.launch(); t.after(() => browser.close());
	const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true }), page = await ctx.newPage();
	const asked = [], answers = [];
	let slow = 0;
	await ctx.route("**/api/sessions/s*?after=*", async r => {
		const u = new URL(r.request().url()); asked.push(u.pathname.split("/").pop() + ":" + u.searchParams.get("after"));
		if (slow) await new Promise(res => setTimeout(res, slow));
		const resp = await r.fetch(); const body = await resp.json(); answers.push(body); return r.fulfill({ response: resp, json: body });
	});
	await page.addInitScript(() => { if (!sessionStorage.seen) { localStorage.phiRemoteSession = "s1"; sessionStorage.seen = 1; } });
	await page.goto(`${base}/#token=${token}`);
	await page.getByText("one message 5").waitFor();
	assert.equal(asked[0], "s1:0", "a cold open is after=0");
	await page.locator('#sessions [data-id="s2"]').click();
	await page.getByText("two message 5").waitFor();
	assert.ok(asked.includes("s2:0"));
	const c1 = await page.evaluate(() => JSON.parse(localStorage["phiS:s1"]).cursor);
	assert.ok(c1 > 0, "s1 cached with its cursor");
	assert.ok(await page.evaluate(() => !!localStorage["phiS:s2"]), "s2 cached separately");
	assert.equal(await page.evaluate(() => localStorage.phiRemoteLast), undefined, "the single last-session copy is gone");
	// Back to s1 with a slow Mac: the cached copy paints before the answer arrives.
	slow = 1500; asked.length = 0;
	await page.locator('#sessions [data-id="s1"]').click();
	await page.getByText("one message 5").waitFor({ timeout: 500 });
	await page.waitForTimeout(1700);
	assert.deepEqual(asked, [`s1:${c1}`], "back on s1 it asks only after its cursor");
	slow = 0;
	// Reconnect after a gap: page closed, two messages arrive, page reopens on s1.
	await page.close();
	await put("s1", msgs("one", 8));
	asked.length = 0; answers.length = 0;
	const again = await ctx.newPage();
	await again.goto(`${base}/`);
	await again.getByText("one message 7").waitFor();
	const i = asked.findIndex(a => a.startsWith("s1:"));
	assert.ok(i >= 0 && asked[i] !== "s1:0", `reconnect asks after the cached cursor (${asked})`);
	assert.deepEqual(answers[i].changed.map(([k]) => k), [6, 7], "and gets only the missed messages");
	// A live nudge on the open session fetches the change, nothing more.
	asked.length = 0;
	await put("s1", msgs("one", 9));
	await again.getByText("one message 8").waitFor();
	assert.ok(asked.every(a => a.startsWith("s1:") && a !== "s1:0"), String(asked));
});

for (const [name, width, height] of [["iPhone", 402, 874], ["iPad", 1180, 820], ["monitor", 1920, 1080]])
	test(`${name} ${width}: a session opens through after=0 and paints`, async t => {
		const { chromium } = await import("playwright");
		const { base, token, put } = await hubWith(t);
		await put("s1", msgs("w", 4));
		const browser = await chromium.launch(); t.after(() => browser.close());
		const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 761 });
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`);
		await page.getByText("w message 3").waitFor();
		assert.ok(await page.locator("#messages .msg").count() >= 4);
	});

// Over the relay the open read goes out with the hello, not after the session list comes back (one round trip saved on a cold open).
test("relay, iPad 1180: the session read does not wait for the session list", async t => {
	const { chromium } = await import("playwright");
	const { createServer, request } = await import("node:http");
	const { randomBytes } = await import("node:crypto");
	const { fakeRelay } = await import("../preview/rig.mjs");
	const { startRemoteRelayAgent } = await import("../../../plugins/remote/transports/cloudflare/relay-agent.ts");
	const { base, token, put } = await hubWith(t);
	await put("s1", msgs("r", 4));
	// The Mac does not answer the session list until the message is painted, so only a read that does not wait for it can pass.
	let answerList; const painted = new Promise(r => { answerList = r; });
	const slow = createServer((req, res) => {
		const go = () => { const p = request(base + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on("error", () => { try { res.writeHead(503); res.end(); } catch {} }); req.pipe(p); };
		if (req.url === "/api/sessions") painted.then(go); else go();
	});
	await new Promise(r => slow.listen(0, "127.0.0.1", r));
	const relay = await fakeRelay(), secret = randomBytes(32).toString("base64url");
	const agent = startRemoteRelayAgent({ origin: relay.origin + "/", secret, localBase: `http://127.0.0.1:${slow.address().port}`, localToken: token, router: { pick: () => "proxy", ok() {}, fail() {} } });
	await agent.ready;
	const browser = await chromium.launch();
	t.after(async () => { answerList(); await browser.close(); agent.stop(); await new Promise(r => setTimeout(r, 200)); slow.closeAllConnections?.(); slow.close(); relay.close(); });
	const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	await page.goto(`${relay.origin}/#key=${secret}`);
	await page.locator("#messages").getByText("r message 3").waitFor({ timeout: 30000 });
});
