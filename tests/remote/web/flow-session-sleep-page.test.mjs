// @area ui-phone @speed pr
// brook 2026-12-29: a sleeping session "stays in the list, and wakes when needed". What the page shows: its row in place with a moon,
// and a tap that starts it once and shows its chat. The hub's rules are in tests/remote/hub/flow-session-sleep.test.mjs.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
useBrowser();
const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };

for (const [name, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${name}: a sleeping session keeps its row, with a moon; a tap starts it once and shows its chat`, async t => {
		const dir = mkdtempSync(join(tmpdir(), "phi-sleep-page-")), sessionsDir = join(dir, "sessions"), launched = [];
		mkdirSync(join(sessionsDir, "w"), { recursive: true });
		writeFileSync(join(sessionsDir, "w", "2026-12-29T00-00-00-000Z_paper.jsonl"), JSON.stringify({ type: "session", version: 3, id: "paper", timestamp: "2026-12-29T00:00:00.000Z", cwd: dir }) + "\n");
		const put = (id, extra = {}) => fetch(`http://127.0.0.1:${hub.port}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: id, named: true, cwd: dir, busy: false, messages: [{ id: "0", role: "user", text: `hello from ${id}` }], ...extra }) });
		const hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: dir, sessionsDir, timing: { sweepMs: 50 }, sleep: () => ({ on: true, minutes: 30, only: [] }),
			stopped: { panes: async () => [], registerMs: 5000, running: () => new Set() },
			launch: async (_cwd, file) => { launched.push(file); setTimeout(() => void put("paper"), 300); } });
		t.after(() => hub.close());
		await put("notes"); await put("paper");
		await fetch(`http://127.0.0.1:${hub.port}/agent/paper?asleep=1`, { method: "DELETE", headers });
		const page = await newPage(t, { viewport, hasTouch: viewport.width < 1900 }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`http://127.0.0.1:${hub.port}/#token=${token}`);
		const row = page.locator("[data-id=paper], [data-session=paper]").filter({ visible: true }).first();
		await page.waitForFunction(() => typeof sessions !== "undefined" && sessions.some(s => s.id === "paper" && s.asleep));
		if (viewport.width < 700) { await page.getByRole("button", { name: "Sessions", exact: true }).tap(); await page.waitForFunction(() => document.body.classList.contains("open") && !document.getAnimations().some(a => a instanceof CSSTransition)); }
		await row.waitFor({ timeout: 5000 });
		const moon = row.locator(".state.asleep");
		await moon.waitFor({ timeout: 5000 });
		const box = await moon.boundingBox(), r = await row.boundingBox();
		assert.ok(box.width >= 10 && box.x >= r.x && box.x + box.width <= r.x + r.width + 1 && box.y >= r.y && box.y + box.height <= r.y + r.height + 1, "the moon is inside its row");
		assert.equal(launched.length, 0, "loading the page, and what it opens by itself, starts nothing");
		await page.getByText("hello from notes").filter({ visible: true }).first().waitFor({ timeout: 5000 });
		if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${viewport.width}.png` });
		await row.click();
		await page.getByText("hello from paper").filter({ visible: true }).first().waitFor({ timeout: 10_000 });
		assert.equal(launched.length, 1, "started once");
		if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${viewport.width}-open.png` });
		assert.deepEqual(errors, []);
	});
}
