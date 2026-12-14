// @area ui-phone @speed pr
// 4u shows the same working spinner as any session while (and only while) it runs a turn;
// brook 11-23: "By line" grouping and the "No line" bucket are gone (sidebar v2: one flat list, see flow-sidebar-v2.test.mjs).
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const tk = "g".repeat(32);
async function setup(t, shot) {
	const hub = await startRemoteHub({ token: tk, port: 0 });
	const browser = await chromium.launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${tk}`, "content-type": "application/json" };
	const put = (id, body) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ cwd: "/tmp", messages: [{ id: "a", role: "user", text: "hi" }], ...body }) });
	await put("phi-foryou", { name: "for-you", busy: true });
	await put("m1", { name: "minara-1" }); await put("p1", { name: "phi" }); await put("m2", { name: "minara-2" }); await put("z1", { name: "2027" });
	const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "p1"; });
	await page.goto(`${base}/#token=${tk}`);
	await page.waitForSelector("#sessions [data-id='m2']");
	return { page, put };
}

test("4u row spins while 4u runs a turn, and stops when it goes idle", async t => {
	const { page, put } = await setup(t);
	await page.waitForSelector("#sessions .row[data-id=phi-foryou] .state.working");
	await page.screenshot({ path: "/tmp/fy-busy-after.png" });
	await put("phi-foryou", { name: "for-you", busy: false });
	await page.waitForSelector("#sessions .row[data-id=phi-foryou] .state.working", { state: "detached" });
});
