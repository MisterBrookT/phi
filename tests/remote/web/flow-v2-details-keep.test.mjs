// @area ui-phone @speed pr
// phi-personal 12-19 (4u's reply box in the new page's inspector lost focus every 5 s): the inspector refreshes its view
// every few seconds; a plugin view whose render() returns the node already shown is left alone, so a textarea in it keeps
// focus, selection and text. A view that returns a new node is still redrawn. One case per layout (402, 1180, 1920).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser, ensureTab } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-dkeep-"));
process.env.STATE_EVENTS = join(dir, "events");
const { emit } = await import("../../../state/index.ts");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
// An orphaned sleep as the session's pid, so the page never attaches to this process's pane (flow-term.test.mjs, 12-12).
const outside = Number(execFileSync("sh", ["-c", "sleep 600 >/dev/null 2>&1 & echo $!"], { encoding: "utf8" }).trim());
process.on("exit", () => { try { process.kill(outside); } catch {} });
emit("session", "S-a", "started", { fields: { pid: outside, cwd: "/w/a", name: "alpha" } });

const token = "s".repeat(32), browser = useBrowser(), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
let hub, base, beat;
const put = () => fetch(`${base}/agent/S-a`, { method: "PUT", headers, body: JSON.stringify({ name: "alpha", named: true, cwd: "/w/a", busy: false, messages: [] }) });
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") });
	base = `http://127.0.0.1:${hub.port}`;
	await put(); beat = setInterval(put, 3000);
});
test.after(async () => { clearInterval(beat); await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {}); await hub.close(); });

for (const [device, viewport] of [["iphone", { width: 402, height: 874 }], ["ipad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`v2 ${device} ${viewport.width}: a plugin view that keeps its node keeps a focused textarea across inspector refreshes`, async t => {
		const page = await newPage(t, { viewport, colorScheme: "dark" }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}/v2/#token=${token}`);
		// brook 12-20: /v2/ spawns no shell on a visit with no tab; this test opens its own.
		await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 30000 });
		// Global plugin views are available before a terminal exists. Tab views must not render then.
		const viewWithoutTab = await page.evaluate(async () => {
			// Earlier layouts can leave a terminal in the shared hub. Exercise the empty state explicitly.
			const previous = active;
			active = undefined;
			let tabRenders = 0;
			hooks.on("detailsViews", () => [
				{ id: "global-test", name: "Global", render: () => document.createTextNode("Global content") },
				{ id: "tab-test", name: "Tab", requiresTab: true, render: () => { tabRenders++; return document.createTextNode("Tab content"); } },
			]);
			detailsView = "global-test";
			await detailsRefresh();
			const global = document.querySelector("#dbody").textContent;
			detailsView = "tab-test";
			await detailsRefresh();
			const tab = document.querySelector("#dbody").textContent;
			active = previous;
			return { global, tab, tabRenders };
		});
		assert.deepEqual(viewWithoutTab, { global: "Global content", tab: "", tabRenders: 0 });
		await ensureTab(page);
		await ensureTab(page);
		await page.waitForFunction(() => document.querySelector('#rows .row[data-id="S-a"]'), null, { timeout: 20000 });
		await page.evaluate(() => {
			window.keep = document.createElement("div"); window.keep.innerHTML = '<textarea id="reply"></textarea>';
			window.fresh = 0;
			hooks.on("detailsViews", () => [{ id: "keep", name: "Keep", render: () => window.keep }, { id: "fresh", name: "Fresh", render: () => { const d = document.createElement("div"); d.className = "fresh"; d.textContent = String(++window.fresh); return d; } }]);
			detailsView = "keep";
		});
		await page.evaluate(() => detailsRefresh());
		await page.waitForSelector("#dbody #reply");
		await page.evaluate(() => { const r = document.getElementById("reply"); r.value = "hello Ann"; r.focus(); r.setSelectionRange(2, 5); });
		for (let i = 0; i < 3; i++) await page.evaluate(() => detailsRefresh());
		const s = await page.evaluate(() => { const r = document.getElementById("reply"); return { focused: document.activeElement === r, value: r.value, sel: [r.selectionStart, r.selectionEnd] }; });
		assert.deepEqual(s, { focused: true, value: "hello Ann", sel: [2, 5] }, "focus, text and selection stay");
		// A view that returns a new node each time is still redrawn.
		await page.evaluate(() => { detailsView = "fresh"; });
		await page.evaluate(() => detailsRefresh()); await page.evaluate(() => detailsRefresh());
		assert.equal(await page.locator("#dbody .fresh").textContent(), "2");
		assert.deepEqual(errors, []);
	});
}
