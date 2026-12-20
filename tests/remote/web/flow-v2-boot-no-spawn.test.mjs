// @area ui-phone @speed pr
// brook 12-20 (/v2/ readiness item 4: "opening /v2/ when no terminal tab exists spawns a fresh shell in ~ on every
// visit"): a visit with no tab opens none; the page shows an empty state with a "New terminal" button, the same view
// left after the last tab closes. Loading /v2/ twice leaves /api/term/tabs empty; the button opens one.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-v2boot-"));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "b".repeat(32), browser = useBrowser(), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {}); await hub.close(); });
const tabsNow = async () => (await (await fetch(`${base}/api/term/tabs`, { headers })).json());
const list = v => Array.isArray(v) ? v : v.tabs || [];

test("v2 monitor 1920: two visits with no tab spawn none; New terminal opens one", async t => {
	for (let i = 0; i < 2; i++) {
		const page = await newPage(t, { viewport: { width: 1920, height: 1080 }, colorScheme: "dark" });
		await page.goto(`${base}/v2/#token=${token}`);
		await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
		await page.waitForSelector("#empty button", { timeout: 5000 });
		if (i === 0 && process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
		await page.close();
	}
	assert.deepEqual(list(await tabsNow()), []);
	const page = await newPage(t, { viewport: { width: 1920, height: 1080 } });
	await page.goto(`${base}/v2/#token=${token}`);
	await page.waitForSelector("#empty button", { timeout: 20000 });
	await page.click("#empty button");
	await page.waitForFunction(() => window.__tabs.size === 1 && !document.querySelector("#empty"), null, { timeout: 10000 });
	assert.equal(list(await tabsNow()).length, 1);
	// Closing the last tab goes back to the empty state, not a new shell.
	await page.evaluate(() => closeTab([...window.__tabs.keys()][0]));
	await page.waitForSelector("#empty button", { timeout: 5000 });
	await new Promise(r => setTimeout(r, 500));
	assert.deepEqual(list(await tabsNow()), []);
	void homedir;
});
