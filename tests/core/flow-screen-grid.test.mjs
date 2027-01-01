// @area ui-phone @speed pr
// @passes-on-base 2027-01-02 taken over from phi's add-on, which tested phi's own code; the code did not change
// brook 11-09: "why it moved to here... our page structure not stable" and "ipad, mac, iphone side'd better share some same status, so
// that no one drift". One screen model in one fixed order, and the page shows exactly its rows in every combination of states.
import assert from "node:assert/strict";
import test from "node:test";
import { screenOrder, screenRows, statusPart, todoPart } from "../../plugins/core/screen-state.ts";
import { shownRow, subagentLine } from "../../plugins/core/subagent-line.ts";
import { registerWidgetSlot } from "../../plugins/core/widget-order.ts";
import { startRemoteHub } from "../../plugins/remote/hub/remote-hub.ts";
import { newPage, useBrowser } from "../helpers/browser.mjs";

// A made-up plugin with a row of its own; the page has no drawing for it.
registerWidgetSlot({ key: "tide-strip", kind: "tide" }, "phi-todo");
const now = Date.now(), row = { agent: "worker", task: "split core", startedAt: now - 60_000, model: "opus 5.5", running: true };
const todo = todoPart([{ id: 1, text: "ship it", status: "active" }, { id: 2, text: "test it", status: "pending" }]);
const text = s => [s.wait && "Waiting on phi, next check 15:13", s.jobs && "1 background job running"].filter(Boolean).join(", ") || undefined;
const rowsOf = s => screenRows({ todo: s.todo ? todo : undefined, tide: s.tide ? { count: 1, text: "high at noon" } : undefined, status: statusPart(text(s), s.busy), subagents: s.helper ? [shownRow(row, now)] : undefined });
const FLAGS = ["busy", "wait", "jobs", "helper", "todo", "tide"];
const grid = Array.from({ length: 2 ** FLAGS.length }, (_, n) => Object.fromEntries(FLAGS.map((f, i) => [f, !!(n >> i & 1)])));

test(`${grid.length} states, one model: status, todo, a plugin's row, helpers, always in this order`, () => {
	assert.deepEqual(screenOrder(), ["status", "todo", "tide", "subagents"]);
	for (const s of grid) {
		const rows = rowsOf(s), key = JSON.stringify(s), status = s.wait || s.jobs && !s.busy;
		assert.deepEqual(rows.map(r => r.kind), [status && "status", s.todo && "todo", s.tide && "tide", s.helper && "subagents"].filter(Boolean), key);
		if (status) assert.equal(rows[0].status.spin, s.wait, `only a wait spins ${key}`);
	}
});

/** What the page must show: a wait and its check in the strip, jobs alone as a note, the rest in the inspector. */
const wanted = s => ({
	strip: [s.helper && "1 helper", s.wait && "waiting on phi", s.wait && "check 15:13", s.todo && "0/2 todo"].filter(Boolean),
	note: s.jobs && !s.wait && !s.busy ? ["1 background job running"] : [],
	todo: s.todo ? ["ship it"] : [], helpers: s.helper ? [subagentLine(row, now).replace(/\s+/g, " ")] : [], working: s.busy,
});
/** Runs in the page. A running helper leads with a turning spinner; its line is what counts here. */
const drawn = () => {
	const on = q => [...document.querySelectorAll(q)].filter(e => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().height > 0).map(e => e.textContent.replace(/\s+/g, " ").trim());
	return { strip: on("#wsStrip button"), note: on("#inspJobNote"), todo: on("#todoNow"), helpers: on("#helpers .sa-row").map(l => l.replace(/^[\u2800-\u28ff] /, "")), working: on("#thinking").length > 0 };
};

useBrowser();
for (const [name, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) test(`page on ${name}: every state shows the model's rows and nothing else`, { timeout: 120_000 }, async t => {
	const token = "g".repeat(32), hub = await startRemoteHub({ token, port: 0 }); t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`, page = await newPage(t, { viewport, hasTouch: name !== "monitor" }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	const put = s => fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "work", named: true, cwd: "/tmp", busy: s.busy, messages: [{ id: "m", role: "assistant", text: "Morning" }], screen: rowsOf(s), footer: { right: "model" } }) });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	await put(grid[0]); await page.goto(`${base}/#token=${token}`); await page.getByText("Morning").waitFor();
	await page.evaluate(() => ws.toggleInspector(true));
	await page.evaluate(`window.drawn = ${drawn}`);
	// The page draws nothing for the plugin's row: one state with everything on is enough for it there.
	for (const s of grid.filter(s => !s.tide || FLAGS.every(f => s[f]))) {
		const want = wanted(s); await put(s);
		await page.waitForFunction(w => JSON.stringify(drawn()) === w, JSON.stringify(want), { timeout: 4000 }).catch(() => {});
		assert.deepEqual(await page.evaluate(() => drawn()), want, JSON.stringify(s));
	}
	assert.deepEqual(errors, []);
});
