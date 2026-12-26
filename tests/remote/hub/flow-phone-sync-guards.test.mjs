// @area ui-phone @speed pr
// brook 11-27 (spec/PhoneSync.tla): "the phone page must end up showing the Mac's latest messages without a force-quit,
// and new lines never move the view while I read higher up." The model's four guards, one test each, failing on the 11-27 code.
// Trace: each step the model names is logged as a one-line diag event (window.phiTraceLog, phiDiag "tr…").
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, request } from "node:http";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const msgs = (tag, n, long = 0) => Array.from({ length: n }, (_, i) => ({ id: `${tag}${i}`, role: i % 2 ? "assistant" : "user", text: `${tag} message ${i} ` + "word ".repeat(long) }));
const vis = (page, v) => page.evaluate(v => { Object.defineProperty(document, "hidden", { value: !v, configurable: true }); Object.defineProperty(document, "visibilityState", { value: v ? "visible" : "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, v);

async function setup(t, { hubOpts = {}, viewport = { width: 1180, height: 820 }, init, proxy = false, n = 4, long = 0 } = {}) {
	const { chromium } = await import("playwright");
	const d = mkdtempSync(join(tmpdir(), "guards-")), token = "g".repeat(32);
	const hub = await startRemoteHub({ token, port: 0, home: d, ...hubOpts });
	const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const hubBase = `http://127.0.0.1:${hub.port}`;
	const put = messages => fetch(`${hubBase}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "s1", named: true, cwd: d, busy: false, messages }) });
	await put(msgs("a", n, long));
	// Optional proxy in front of the hub that can silence the open event streams (a zombie stream: open, carries nothing).
	const streams = new Set(); let server;
	if (proxy) {
		server = createServer((req, res) => {
			const p = request(hubBase + req.url, { method: req.method, headers: req.headers }, r => {
				res.writeHead(r.statusCode, r.headers);
				if (req.url.startsWith("/api/events")) { const s = { muted: false }; streams.add(s); r.on("data", c => { if (!s.muted) res.write(c); }); r.on("end", () => res.end()); res.on("close", () => { streams.delete(s); p.destroy(); }); }
				else r.pipe(res);
			});
			p.on("error", () => { try { res.writeHead(502); res.end(); } catch {} });
			req.pipe(p);
		});
		await new Promise(r => server.listen(0, "127.0.0.1", r));
	}
	const base = proxy ? `http://127.0.0.1:${server.address().port}` : hubBase;
	const browser = await chromium.launch();
	t.after(async () => { await browser.close(); server?.closeAllConnections?.(); server?.close(); await hub.close().catch(() => {}); });
	const ctx = await browser.newContext({ viewport, hasTouch: true }), page = await ctx.newPage();
	await page.addInitScript(init || (() => {}));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	await page.goto(`${base}/#token=${token}`);
	await page.getByText(`a message ${n - 1}`).waitFor();
	return { page, ctx, put, mute: () => { for (const s of streams) s.muted = true; } };
}

const until = async (f, ms = 5000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error("timed out waiting"); await new Promise(r => setTimeout(r, 20)); } };

// Hangs the next read of s1 (a request lost mid-flight: never answered), then lets later reads through.
async function hangNext(ctx) {
	const st = { hang: 1, hung: 0 };
	// A read the page still has under way (the stream just opened) can bring the next message itself: then nothing hangs and the
	// test has nothing to see (CI, 2026-12-26: hung 0). So the page is quiet first.
	await ctx.pages()[0].waitForFunction(() => syncing.size === 0 && syncAgain.size === 0);
	await ctx.route("**/api/sessions/s1?after=*", r => { if (st.hang > 0) { st.hang--; st.hung++; return; } return r.continue(); });
	return st;
}

// Rule (GuardTimeout): a read that never answers is given up after its time limit and sent again; the page then catches up.
// brook 11-27, spec/PhoneSync.tla GuardTimeout
test("GuardTimeout: a hung ?after= read is dropped after its limit and a fresh read catches up", async t => {
	const { page, ctx, put } = await setup(t, { init: () => { window.__phiReadMs = 600; } });
	const st = await hangNext(ctx);
	await put(msgs("a", 5)); // nudge -> read -> hangs
	await page.getByText("a message 4").waitFor({ timeout: 5000 });
	assert.equal(st.hung, 1);
	assert.ok((await page.evaluate(() => window.phiTraceLog.join(" "))).includes("Timeout"), "Timeout traced");
});

// Rule (GuardFresh): coming back to the page always starts a fresh read; it never waits on a read already in flight.
// brook 11-27, spec/PhoneSync.tla GuardFresh
test("GuardFresh: becoming visible reads fresh instead of waiting on the hung read", async t => {
	const { page, ctx, put } = await setup(t);
	const st = await hangNext(ctx);
	await put(msgs("a", 5)); // nudge -> read -> hangs (the read limit, 10 s, is longer than this test waits)
	await until(() => st.hung === 1);
	await vis(page, false); await vis(page, true);
	await page.getByText("a message 4").waitFor({ timeout: 3000 });
	assert.equal(st.hung, 1);
	assert.match(await page.evaluate(() => window.phiTraceLog.join(" ")), /Wake/);
});

// Rule (GuardWatchdog): a stream that stays open but carries nothing (no event, no ping) past ~2 ping periods is reopened, then read fresh.
// brook 11-27, spec/PhoneSync.tla GuardWatchdog
test("GuardWatchdog: a silent (zombie) stream is reopened and the page catches up", async t => {
	const { page, put, mute } = await setup(t, { proxy: true, hubOpts: { eventPingMs: 200 }, init: () => { window.__phiQuietMs = 1200; } });
	mute();
	await put(msgs("a", 5)); // its nudge is lost on the silent stream
	await page.getByText("a message 4").waitFor({ timeout: 6000 });
	assert.match(await page.evaluate(() => window.phiTraceLog.join(" ")), /Watchdog/);
});
// GuardScroll: pending (brook 11-27), waiting for iPad diagnostics; see spec/README.md.
