// @area ui-phone @speed pr
// brook 2026-12-19 (phi-personal pp-v2-4u, asked by phi-personal-2): the Inbox gives plugins a slot, so 4u's items show there
// without a base change per plugin. Rule: on /v2/ at iPhone 402, iPad 1180 and monitor 1920,
// - hook 'inboxRows' -> [{id, g, name, lines[], open()}]: rows in the Inbox's groups (g = needs | working | waiting |
//   background | idle) beside the sessions; picking one runs its open() and closes the panel. A throwing hook is skipped.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-slots-"));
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
	test(`v2 ${device} ${viewport.width}: plugin rows in the Inbox`, async t => {
		const page = await newPage(t, { viewport, colorScheme: "dark" }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}/v2/#token=${token}`);
		await page.waitForFunction(() => document.querySelector('#rows .row[data-id="S-a"]'), null, { timeout: 20000 });
		await page.evaluate(() => {
			document.body.classList.add("show-side");
			window.picked = [];
			hooks.on("inboxRows", () => { throw new Error("a broken plugin"); });
			hooks.on("inboxRows", () => [{ id: "fy-1", g: "needs", name: "4u", lines: ["mail: reply to Ann"], open: () => window.picked.push("fy-1") }]);
		});
		// The Inbox: the plugin row in Needs you; picking it runs open() and closes the panel.
		await page.evaluate(() => showInbox(true));
		await page.waitForSelector("#inbox:not([hidden])");
		const rows = await page.evaluate(() => [...document.querySelectorAll("#inbox [data-inbox]")].map(b => [b.dataset.inbox, b.innerText.replace(/\s+/g, " ").trim()]));
		assert.deepEqual(rows[0], ["plugin:fy-1", "4u mail: reply to Ann"], `needs you first: ${JSON.stringify(rows)}`);
		assert.equal((await page.evaluate(() => [...document.querySelectorAll("#inbox .inbox-h")].map(h => h.textContent)))[0], "Needs you");
		await page.click('#inbox [data-inbox="plugin:fy-1"]');
		await page.waitForFunction(() => document.getElementById("inbox").hidden);
		assert.deepEqual(await page.evaluate(() => window.picked), ["fy-1"]);
		assert.deepEqual(errors, []);
	});
}
