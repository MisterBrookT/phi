// @area ui-phone @speed pr
// 2026-12-25 (found by the Roles tab's test at iPad 1180): the inspector covered the model sheet's right edge, so the buttons
// there could not be tapped. Rule: at iPad 1024 and 1180 and monitor 1920, with the inspector open, an open model menu
// (brook 2026-12-28: the sheet became the one menu) is on top along its whole right edge, and the inspector is reachable again once it is closed.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

useBrowser();
const token = "m".repeat(32), model = { id: "a/b", name: "Opus" };
for (const [layout, width, height] of [["iPad", 1024, 768], ["iPad", 1180, 820], ["monitor", 1920, 1080]]) {
	test(`${layout} ${width}: an open model menu is above the inspector`, async t => {
		const hub = await startRemoteHub({ token, port: 0, transports: [], plugins: [] }); t.after(() => hub.close());
		const base = `http://127.0.0.1:${hub.port}`;
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, model, models: [model], messages: [{ id: "u", role: "user", text: "hi" }] }) });
		const page = await newPage(t, { viewport: { width, height } });
		await page.goto(`${base}/v1/#token=${token}`);
		await page.waitForSelector("#messages .msg", { state: "attached" });
		await page.evaluate(() => { ws.toggleInspector(true); if ($("ncMenu").hidden) ncMenu("model"); });
		await page.waitForFunction(() => !$("ncMenu").hidden && $("inspector").getBoundingClientRect().right <= innerWidth);
		const covered = await page.evaluate(() => { const r = $("ncMenu").getBoundingClientRect(), out = []; for (let y = r.top + 24; y < r.bottom - 24; y += 24) if (!document.elementFromPoint(r.right - 8, y)?.closest("#ncMenu")) out.push(Math.round(y)); return out; });
		assert.deepEqual(covered, [], "points on the menu's right edge that something else covers");
		await page.evaluate(() => ncMenuClose());
		assert.equal(await page.evaluate(() => { const r = $("inspector").getBoundingClientRect(); return !!document.elementFromPoint(r.left + 20, r.top + 120)?.closest("#inspector"); }), true, "the inspector is reachable again");
	});
}
