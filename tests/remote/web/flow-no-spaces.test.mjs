// @area ui-phone @speed pr
// brook 2026-12-27 (IPAD-ACCOUNTS.md section 2): "\"+ Space\" goes. Remove the strip and the feature, not only the button."
// Rule: the session list starts at the top of its box, with no strip and no gap where the strip was, and a session's ⋯
// menu has no Space part. Data from before is ignored: a board or saved row that still carries a space lists every
// session, a saved phiSpace hides none, and an old page's POST /api/groups/space is refused and changes nothing.
// One case per width (402, 1180, 1920).
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";
import { kvGet, kvSet } from "../../../plugins/core/phidb.ts";
import { groupsHub } from "../../../plugins/remote/hub/groups.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");

test("hub: a stored space is ignored, an old page's space call is refused and the board stays the same", async t => {
	const home = mkdtempSync(join(tmpdir(), "phi-no-spaces-")), token = "s".repeat(32);
	kvSet("session-spaces", { a: "Build" }, home);
	const hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: home, plugins: [groupsHub({ phiHome: home, tickMs: 50 })] });
	t.after(async () => { await hub.close(); rmSync(home, { recursive: true, force: true }); });
	const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const put = await fetch(`${base}/agent/a`, { method: "PUT", headers, body: JSON.stringify({ name: "a", cwd: "/tmp", busy: false, messages: [], space: "Build" }) });
	assert.ok(put.ok, "a row that still sends a space registers");
	const board = async () => (await fetch(`${base}/api/groups`, { headers })).json();
	const before = await board();
	assert.deepEqual(before.sessions.map(s => [s.id, s.space]), [["a", undefined]]);
	assert.equal("spaces" in before, false);
	const res = await fetch(`${base}/api/groups/space`, { method: "POST", headers, body: JSON.stringify({ session: "a", space: "Ship" }) });
	assert.equal(res.status, 404);
	assert.deepEqual(await board(), before);
	assert.deepEqual(kvGet("session-spaces", {}, home), { a: "Build" }, "stored data is left alone");
});

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`sidebar: no space strip, no gap, old space data hides nothing (${layout} ${viewport.width})`, async t => {
		const hub = await startFakeHub(remoteAppHtml);
		hub.state.sessions = hub.state.sessions.map(s => ({ ...s, space: "Build" }));
		const board = { sessions: hub.state.sessions.map(s => ({ id: s.id, name: s.name, cwd: s.cwd, kind: "session", busy: false, waiting: 0, space: "Build" })), groups: [], runs: [], needs: [], spaces: [{ name: "Build", members: ["work"] }] };
		hub.extra = { "/api/groups": () => board };
		const browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const page = await (await browser.newContext({ viewport, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" })).newPage();
		await page.clock.setFixedTime(new Date(STATE.now));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; localStorage.phiSpace = "Build"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
		await settle(page);
		if (viewport.width < 761) await page.evaluate(() => setDrawer(true));
		hub.send("groups", board);
		await page.waitForFunction(() => sideBoard?.spaces?.length === 1);
		await settle(page);
		assert.deepEqual(await page.$$eval("#sessions .row[data-id]", b => b.map(x => x.dataset.id).sort()), hub.state.sessions.map(s => s.id).sort(), "every session is listed");
		const top = await page.$eval("#sessions", box => ({ first: box.firstElementChild.className, gap: box.firstElementChild.getBoundingClientRect().top - box.getBoundingClientRect().top }));
		assert.match(top.first, /^row-(group|wrap)/, "the list starts with a session row or its header");
		assert.ok(Math.abs(top.gap) <= 1, `a ${top.gap} px gap above the list`);
		await page.evaluate(() => sessionMenu("ask"));
		assert.deepEqual(await page.$$eval("#sheetBody button b", b => b.map(x => x.textContent)), ["Close", "Delete"]);
		assert.doesNotMatch(await page.textContent("#sheetBody"), /space/i);
	});
}
