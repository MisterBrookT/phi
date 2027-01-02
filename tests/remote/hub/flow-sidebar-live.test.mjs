// @area ui-phone @speed pr
// @passes-on-base 2027-01-02 cases taken over from phi's add-on, which tested phi's page; the page itself did not change
// brook 11-09 (screenshot of the Mac sidebar "Continue" list): "sidebar cannot show they are working".
// Every session list row shows that session's live state, the very text of its spinner row (one source,
// core/live-line.ts): "Thinking..." while busy, "Waiting on X" with a wait, "2 workers running" with two subagents;
// an idle row shows nothing. The hub's /api/sessions carries it as `live` (the feed any sidebar reads), and the
// page draws it on the Mac desktop page (1920), iPad (1180) and iPhone (390).
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { liveLine, liveActivity } from "../../../plugins/core/live-line.ts";

const WAIT = "Waiting on phi-bell";
const sub = agent => ({ agent, task: "split core.py", startedAt: Date.now() - 5000, running: true });
const SESSIONS = {
	busy: { busy: true, screen: [] },
	wait: { busy: false, screen: [{ kind: "status", status: { text: WAIT, kind: "wait", spin: true } }] },
	workers: { busy: false, screen: [{ kind: "subagents", subagents: [sub("worker"), sub("scout")] }] },
	job: { busy: false, jobs: 1, waiting: 1, screen: [] },
	idle: { busy: false, screen: [] },
	done: { busy: false, screen: [], subagents: [{ ...sub("worker"), running: false }] },
};
const WANT = { busy: "Thinking...", wait: WAIT, workers: "2 workers running", job: "", idle: "", done: "" };
/** Rows with the working symbol: a background job counts as work but has no text (brook 11-09); a finished helper does not. */
const WORKING = new Set(["busy", "wait", "workers", "job"]);

// brook 12-03: the spinner keeps Pi's own text; the list row (liveActivity) still says the wait or the workers.
test("liveActivity: the list row's text; liveLine: the spinner's, Pi's text only", () => {
	for (const [k, s] of Object.entries(SESSIONS)) assert.equal(liveActivity(s), WANT[k], k);
	for (const [k, s] of Object.entries(SESSIONS)) assert.equal(liveLine(s), k === "busy" ? "Working" : "", `spinner ${k}`);
	assert.equal(liveActivity({ busy: false, screen: [{ kind: "subagents", subagents: [sub("w")] }] }), "1 worker running");
	assert.equal(liveActivity({ busy: true, question: { id: "q" } }), "", "asking: nothing");
});

async function withHub(t) {
	const token = "l".repeat(32), hub = await startRemoteHub({ token, port: 0 });
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	for (const [id, s] of Object.entries(SESSIONS))
		await fetch(`${base}/agent/${id}`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: `s-${id}`, cwd: "/tmp", messages: [{ id: "1-1", role: "assistant", text: `hello ${id}` }], ...s }) });
	return { token, base };
}

test("hub /api/sessions: each session carries its live line (the sidebar feed)", async t => {
	const { token, base } = await withHub(t);
	const list = await (await fetch(`${base}/api/sessions`, { headers: { authorization: `Bearer ${token}` } })).json();
	for (const [k, want] of Object.entries(WANT)) assert.equal(list.find(s => s.id === k)?.live ?? "", want, k);
});

for (const [layout, viewport] of [["Mac", { width: 1920, height: 1080 }], ["iPad", { width: 1180, height: 820 }], ["iPhone", { width: 390, height: 844 }]]) {
	test(`session list rows show the working symbol; the spinner keeps Pi's text (${layout} ${viewport.width})`, async t => {
		const { token, base } = await withHub(t), browser = await chromium.launch();
		t.after(() => browser.close());
		const page = await (await browser.newContext({ viewport, hasTouch: layout !== "Mac" })).newPage();
		await page.goto(`${base}/#token=${token}`);
		await page.locator('#sessions .row[data-id="idle"]').waitFor({ state: "attached" });
		if (layout === "iPhone") await page.evaluate(() => document.body.classList.add("open"));
		await page.waitForTimeout(300);
		for (const k of Object.keys(WANT)) {
			// brook 11-09 later ("not text, just simple symbols"): the row shows the spinner symbol, the text stays in its spinner row.
			const live = page.locator(`#sessions .row[data-id="${k}"] .state.working`);
			assert.equal(await page.locator(`#sessions .row[data-id="${k}"] .row-live`).count(), 0, `${k}: no live text in the list`);
			if (!WORKING.has(k)) { assert.equal(await live.count(), 0, `${k}: idle shows nothing`); continue; }
			assert.ok(await live.isVisible(), `${k}: spinner visible`);
			await page.evaluate(id => { localStorage.phiRemoteSession = id; }, k);
			await page.evaluate(id => document.querySelector(`#sessions .row[data-id="${id}"]`).click(), k);
			await page.getByText(`hello ${k}`).first().waitFor();
			await page.waitForTimeout(300);
			assert.match(await page.locator("#thinking .tl-t").textContent(), /^(Working)?$/, `${k}: the spinner holds only Pi's text`);
			if (layout === "iPhone") { await page.evaluate(() => document.body.classList.add("open")); await page.waitForTimeout(400); }
		}
		await page.screenshot({ path: `.shots/sidebar-live-${viewport.width}.png` });
	});
}
