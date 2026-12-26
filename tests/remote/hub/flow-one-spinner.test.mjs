// @area ui-phone @speed pr @deploy
// @passes-on-base screenshots only with PHI_SHOTS_DIR (2026-12-26: the relay deploy ran this in the live folder); same behaviour checked
// @passes-on-base fixture labels only (brook 12-03 waits drop the quoted message); same behaviour checked
// brook 12-03 supersedes the merge below: the spinner keeps Pi's own text; the wait rides the one strip. Still never two spinners.
// brook 11-09 (third time asking, 4u 4350bb68): "Waiting on X" must be MERGED INTO the agent reply spinner, the same single
// row as "Thinking…", not a separate spinner/row anywhere else. Never two spinners. Busy and waiting: still one row.
// brook 11-09 later ("sidebar cannot show they are working"): the session list row repeats the same text (remote-sidebar-live), so the list is not counted here.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const WAIT = "Waiting on phi";
for (const [layout, viewport] of [["iPhone", { width: 390, height: 844 }], ["iPad", { width: 1180, height: 820 }]]) {
	test(`one spinner row (${layout}): the wait sits in the Thinking row, idle and busy; never a second spinner`, async t => {
		const token = "s".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		const put = busy => fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "work", cwd: "/tmp", busy, messages: [{ id: "1-1", role: "assistant", text: "hello spinner" }], screen: [{ kind: "status", status: { text: WAIT, kind: "wait", spin: true } }, { kind: "todo", todo: { done: 0, total: 1, now: "step one", items: [{ id: "1", text: "step one", status: "active" }] } }], footer: { status: busy ? `${WAIT}` : WAIT, right: "Opus" } }) });
		await put(false);
		const page = await (await browser.newContext({ viewport, hasTouch: true })).newPage();
		await page.addInitScript(() => { localStorage.phiWs = JSON.stringify({ insp: true }); /* brook 11-26: these rows live in the inspector now */ localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`); await page.getByText("hello spinner").waitFor();
		const look = () => page.evaluate(w => {
			const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
			const spins = [...new Set([...document.querySelectorAll(".spin, .typing")].filter(vis).map(e => e.closest("#thinking, #phoneWaits, .status-row, [id]")))];
			const holders = [...document.querySelectorAll("body *")].filter(e => vis(e) && e.children.length === 0 && e.textContent.includes(w) && !e.closest("#sessions"));
			return { spinIds: spins.map(e => e.id), spins: spins.length, holders: holders.map(e => e.closest("#thinking") ? "thinking" : (e.closest("[id]")?.id || e.tagName)) };
		}, WAIT);
		for (const busy of [false, true]) {
			await put(busy); await page.waitForTimeout(700);
			const g = await look();
			assert.deepEqual(g.holders, [], `${busy ? "busy" : "idle"}: the full wait text is nowhere but split in the strip: ${JSON.stringify(g)}`);
			assert.equal(await page.locator('#wsStrip [data-insp-go="waits"]').textContent(), "waiting on phi", "the strip holds the wait");
			assert.equal(g.spins, busy ? 1 : 0, `${busy ? "busy" : "idle"}: one spinner while busy (Pi's), none idle ${JSON.stringify(g)}`);
		}
		if (process.env.PHI_SHOTS_DIR) await page.screenshot({ path: `${process.env.PHI_SHOTS_DIR}/one-spinner-${viewport.width}.png` });
	});
}
