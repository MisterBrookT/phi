// @area ui-phone @speed pr
// brook 12-20 (/v2/ readiness, item 2): "iPad 820: the sidebar and the inspector stay columns, leaving the terminal 429 px
// (~45 cols)". Under 1000 px both panels are overlays over the terminal (scrim, tap outside closes), so the terminal takes
// the width; 1000 px and up they dock as columns. One case per width (820, 1180), in WebKit and Chromium.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { ensureTab } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-povl-"));
process.env.STATE_EVENTS = join(dir, "events");
const { emit } = await import("../../../state/index.ts");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const outside = Number(execFileSync("sh", ["-c", "sleep 600 >/dev/null 2>&1 & echo $!"], { encoding: "utf8" }).trim());
process.on("exit", () => { try { process.kill(outside); } catch {} });
emit("session", "S-a", "started", { fields: { pid: outside, cwd: "/w/a", name: "alpha" } });

const token = "o".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
let hub, base, beat;
const put = () => fetch(`${base}/agent/S-a`, { method: "PUT", headers, body: JSON.stringify({ name: "alpha", named: true, cwd: "/w/a", busy: false, messages: [] }) });
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") });
	base = `http://127.0.0.1:${hub.port}`;
	await put(); beat = setInterval(put, 3000);
});
test.after(async () => { clearInterval(beat); await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {}); await hub.close(); });

const measure = page => page.evaluate(() => {
	const w = s => Math.round(document.querySelector(s).getBoundingClientRect().width), pos = s => getComputedStyle(document.querySelector(s)).position;
	return { terms: w("#terms"), side: pos("#side"), details: pos("#details"), cols: tabs.get(active)?.t?.cols ?? null };
});

for (const [name, kind] of [["webkit", webkit], ["chromium", chromium]]) {
	test(`v2 ${name}: panels overlay under 1000 px, dock at 1180`, async t => {
		const browser = await kind.launch(); t.after(() => browser.close());
		const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, colorScheme: "dark", serviceWorkers: "block" });
		const page = await ctx.newPage(), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}/v2/#token=${token}`);
		await page.waitForFunction(() => document.querySelector('#rows .row[data-id="S-a"]'), null, { timeout: 20000 });
		await ensureTab(page); // /v2/ spawns no shell on a visit with no tab (brook 12-20)
		await page.waitForFunction(() => tabs.get(active)?.t?.cols > 0, null, { timeout: 20000 });

		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-820.png` });
		let m = await measure(page);
		console.log(name, 820, JSON.stringify(m));
		assert.equal(m.side, "fixed", "820: sidebar is an overlay");
		assert.equal(m.details, "fixed", "820: details is an overlay");
		assert.ok(m.terms >= 780, `820: terminal takes the width (${m.terms})`);
		assert.ok(m.cols >= 75, `820: about 80 columns (full width at the iPad font) (${m.cols})`);
		// The details button opens it over the terminal; a tap on the scrim closes it.
		await page.click("#btn-details");
		await page.waitForFunction(() => document.body.classList.contains("show-details"));
		await page.mouse.click(100, 600);
		await page.waitForFunction(() => !document.body.classList.contains("show-details"));

		await page.setViewportSize({ width: 1180, height: 820 });
		await page.waitForTimeout(300);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-1180.png` });
		m = await measure(page);
		console.log(name, 1180, JSON.stringify(m));
		assert.notEqual(m.side, "fixed", "1180: sidebar docks");
		assert.notEqual(m.details, "fixed", "1180: details docks");
		assert.ok(m.terms < 1180 - 300, `1180: columns beside the terminal (${m.terms})`);
		assert.deepEqual(errors, []);
	});
}
