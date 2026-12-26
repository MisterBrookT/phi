// @area ui-phone @speed pr
// tools 2026-12-26 (found while flow-inbox was checked with late data): the open inbox redraws itself every 1.5 s and on every
// board change. Rule: a redraw never moves the keyboard: the same row keeps the focus, also when rows move; when its row is
// gone, the first row has it. A redraw never takes the focus from elsewhere.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
useBrowser();
let hub;
test.before(async () => { hub = await startFakeHub(remoteAppHtml); });
test.after(() => hub?.close());

const board = ids => ({ sessions: ids.map(id => ({ id, name: `name ${id}`, state: "working" })), needs: [] });

for (const [device, width, height] of [["iPhone", 402, 874], ["iPad", 1180, 820], ["monitor", 1920, 1080]]) test(`${device} ${width}: the focused inbox row keeps the focus over redraws`, async t => {
	const page = await newPage(t, { viewport: { width, height }, reducedMotion: "reduce" }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await page.waitForFunction(() => current?.id === "work" && sessionsLoaded); await settle(page);
	const rows = () => page.evaluate(() => [...document.querySelectorAll("#inbox [data-inbox]")].map(b => b.dataset.inbox));
	const focus = () => page.evaluate(() => document.activeElement?.dataset?.inbox ?? document.activeElement?.id);
	const show = async ids => { hub.send("groups", board(ids)); await page.waitForFunction(n => sideBoard?.sessions?.length === n, ids.length); await page.evaluate(() => new Promise(r => setTimeout(r, 0))); };
	const ids = STATE.sessions.map(s => s.id);
	await show(ids);
	await page.evaluate(() => showInbox(true));
	const [first, second] = await rows();
	assert.equal(await focus(), first, "it opens on the first row");
	await page.keyboard.press("ArrowDown"); assert.equal(await focus(), second);
	await page.evaluate(() => inboxPaint());
	assert.equal(await focus(), second, "a redraw with nothing new");
	await show(ids.filter(id => id !== first));
	assert.deepEqual((await rows()).includes(first), false, "the board changed");
	assert.equal(await focus(), second, "a redraw after another row went");
	await show(ids.filter(id => id !== second));
	assert.equal(await focus(), (await rows())[0], "its own row is gone: the first one");
	await page.evaluate(() => document.getElementById("input").focus());
	await show(ids);
	assert.equal(await focus(), "input", "a redraw does not take the focus from elsewhere");
	assert.deepEqual(errors, []);
});
