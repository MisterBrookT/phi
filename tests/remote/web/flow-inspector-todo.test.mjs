// @area ui-phone @speed pr
// @passes-on-base test repair (12-09): the code changed on purpose or the test's setup was stale (CHANGELOG 2026-12-09)
// brook 2026-12-08: "The inspector's Todo shows the whole list. Today on iPad with 4/9 done it shows items 1-5 only, and 6-9
// are missing. The inspector is the full view: show every item (done, current, pending), done items muted. The top line
// '4/9 <current>' stays." Rule: brook 12-08: the inspector is the full view; Todo lists every item, done ones muted.
// Cause: the old strip's box height cap (.todo-list max-height 38vh) clipped the list inside the inspector.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");

test("inspector Todo (ipad 1180): 9 items, 4 done: every item shows, done ones muted, '4/9 <current>' on top", async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const items = Array.from({ length: 9 }, (_, i) => ({ id: String(i + 1), text: `Step ${i + 1} of the plan, with enough words to wrap a little`, status: i < 4 ? "done" : i === 4 ? "active" : "pending" }));
	hub.state.details.work.screen = [{ kind: "todo", todo: { done: 4, total: 9, now: items[4].text, items } }];
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	await page.evaluate(() => { document.getElementById("todoBar").open = true; }); await settle(page);
	assert.match(await page.textContent("#inspTodo summary"), /4\/9\s*Step 5/);
	const rows = page.locator("#inspTodo #todoList li");
	assert.equal(await rows.count(), 9);
	const vis = await page.evaluate(() => { const l = document.getElementById("todoList"), b = l.getBoundingClientRect(); return [...l.children].map(li => { const r = li.getBoundingClientRect(); return r.height > 0 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1 && l.scrollHeight <= l.clientHeight + 1; }); });
	assert.deepEqual(vis, Array(9).fill(true), "every item shows, none clipped behind a scroll box");
	const [done, todo] = await page.evaluate(() => ["li.done", "li.pending"].map(s => getComputedStyle(document.querySelector("#todoList " + s)).color));
	assert.notEqual(done, todo, "done items muted");
	assert.deepEqual(errors, []);
});
