// @area relay/pins @speed pr
// @passes-on-base 2026-12-26 flake fix: waits for the scroll restore instead of 300 ms; same rule
// brook 2026-12-19 (v2 audit, before switching to the New page): "resume after a reload: page reload keeps the open
// session/tab and scroll". The tab came back (?tab=) with its scrollback, but always scrolled to the bottom.
// Rule: a reload keeps each terminal tab's scroll position (lines from the bottom, saved for this browser tab when the page
// goes away); a tab at the bottom stays at the bottom. Both engines. One case per layout (iPhone 402, iPad 1180, monitor 1920).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser, ensureTab } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-rscroll-"));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "k".repeat(32), browser = useBrowser();
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

const screen = page => page.evaluate(() => { const t = tabs.get(active)?.t; if (!t) return ""; const b = t.buffer.active, o = []; for (let y = 0; y < b.length; y++) o.push(b.getLine(y)?.translateToString(true) ?? ""); return o.join("\n"); });
async function waitText(page, re, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { if (re.test(await screen(page))) return; await page.waitForTimeout(150); } assert.match(await screen(page), re); }
// Lines between the view and the bottom, whatever the engine counts from.
const fromBottom = page => page.evaluate(() => { const t = tabs.get(active).t, b = t.buffer.active; return __engine === "xterm" ? b.baseY - b.viewportY : t.viewportY; });
const ready = async page => { await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 30000 }); await ensureTab(page); };

for (const [layout, viewport, engine] of [["iPhone", { width: 402, height: 874 }, ""], ["iPad", { width: 1180, height: 820 }, ""], ["monitor", { width: 1920, height: 1080 }, ""], ["monitor xterm", { width: 1920, height: 1080 }, "?engine=xterm"]]) {
	test(`${layout} ${viewport.width}: a reload keeps the tab's scroll position`, { timeout: 120000 }, async t => {
		const page = await newPage(t, { viewport, hasTouch: viewport.width < 1400 }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}/v2/${engine}#token=${token}`); await ready(page);
		await page.evaluate(() => window.__newTab({}));
		await page.keyboard.type(`seq 1 400; echo mark-${viewport.width}\n`); await waitText(page, new RegExp(`^mark-${viewport.width}$`, "m"));
		await page.evaluate(() => { const t = tabs.get(active).t; t.scrollLines(-100); });
		const before = { id: await page.evaluate(() => active), up: await fromBottom(page) };
		assert.equal(before.up, 100, "scrolled 100 lines up");
		await page.reload(); await ready(page);
		await waitText(page, new RegExp(`^mark-${viewport.width}$`, "m"));
		// The page scrolls back once the replay has settled, and drops the saved place then.
		await page.waitForFunction(() => !termScrollSaved[active], null, { timeout: 15000 });
		assert.deepEqual({ id: await page.evaluate(() => active), up: await fromBottom(page) }, before, "same tab, same place");
		// At the bottom: stays at the bottom.
		await page.evaluate(() => tabs.get(active).t.scrollToBottom());
		await page.reload(); await ready(page); await waitText(page, new RegExp(`^mark-${viewport.width}$`, "m")); await page.waitForTimeout(300);
		assert.equal(await fromBottom(page), 0, "a tab at the bottom stays there");
		assert.deepEqual(errors, []);
	});
}
