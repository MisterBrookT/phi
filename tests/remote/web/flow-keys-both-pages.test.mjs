// @area ui-phone @speed pr
// @passes-on-base 12-26: today's page is used only once its chat is shown; same behaviour checked
// brook 2026-12-13: "one keymap for phi, used by both pages through the same code. The new page must not hand-roll its own
// keys: it registers its actions into the shared keymap, so any key that works on the old page works 100% on the new page,
// and a test proves it (iterate every global keymap entry, fire it on both pages, assert its action runs)."
// Rule: at iPhone 402, iPad 1180 and monitor 1920, on today's page and on the new page (/v2/, a terminal tab focused):
// - every global entry of the shared keymap has an action on both pages (keyRun[id]);
// - pressing the key the page shows for it (Settings and the palette: keyShown) runs that action; in a desktop browser
//   that is the ⌃⇧ fallback for the keys the browser keeps;
// - in a terminal tab a ⌃ key goes to the terminal, not to an app action (⌃P stays the shell's);
// - and a few keys do their job end to end on the new page: ⌘⇧P opens the palette, ⌃⇧T opens a tab, ⌘⇧L hides the
//   sidebar, ⌘D splits (not on iPhone), ⌃⇧W closes the tab.
// - a chat tab (today's page in a frame): a tab key pressed inside it reaches the new page; a chat key pressed on the new page
//   reaches the chat (⌃O expands its tools).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser, ensureTab } from "../../helpers/browser.mjs";
import { settle, startFakeHub } from "../../helpers/ui-net.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-keys-"));
process.env.STATE_EVENTS = join(dir, "events");
const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const { termAsset } = await import("../../../plugins/remote/web/assets/term-assets.ts");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");

const token = "t".repeat(32), browser = useBrowser();
let oldHub, newHub, newBase;
test.before(async () => {
	oldHub = await startFakeHub(remoteAppHtml);
	newHub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") });
	newBase = `http://127.0.0.1:${newHub.port}`;
	await fetch(`${newBase}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ name: "chatty", cwd: "/tmp", messages: [{ id: "m1", role: "user", text: "hello" }] }) });
});
test.after(async () => { await oldHub.close(); await fetch(`${newBase}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await newHub.close(); });

const LAYOUTS = { iphone: { width: 402, height: 874 }, ipad: { width: 1180, height: 820 }, monitor: { width: 1920, height: 1080 } };

async function openOld(t, viewport) {
	const page = await newPage(t, { viewport }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.route("**/term/ninja-keys.js", r => { const a = termAsset("/term/ninja-keys.js"); return r.fulfill({ status: 200, contentType: a.type, body: a.body }); });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${oldHub.base}/#token=${token}`);
	// tools 2026-12-26: a bare ".msg" also matches the hidden "thinking" row, so this passed on a page without any data.
	await settle(page);
	await page.locator("#messages").getByText("Looks good, go on").waitFor();
	await page.locator("#input").blur();
	return { page, errors };
}
async function openNew(t, viewport) {
	const page = await newPage(t, { viewport }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${newBase}/v2/#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
	await ensureTab(page);
	await page.evaluate(() => window.__newTab({ cwd: "/tmp" }));
	await page.waitForFunction(() => document.activeElement?.closest?.(".term.kind-terminal"), null, { timeout: 10000 });
	return { page, errors };
}

// Every global entry with the key this place shows, as Playwright key names.
const entries = page => page.evaluate(() => keyEntries().filter(x => x.scope === "global").map(x => ({ id: x.id, key: keyShown(x), has: !!keyRun[x.id] })));
const PW = { Meta: "Meta", Ctrl: "Control", Alt: "Alt", Shift: "Shift" };
const pwKey = k => { const p = k.split("+"), code = p.pop(); return [...p.map(m => PW[m]), code].join("+"); };

// Spies on every action, presses each key, returns the ids whose action did not run. The spy returns true (handled), so
// nothing else happens and the next key starts from the same page. On the new page a ⌃ key (no ⌘) is the terminal's while a
// terminal has focus: it is pressed with the focus outside the terminal, and inside it must run nothing.
const ctrlOnly = k => !k.includes("Meta") && !(k.startsWith("Ctrl+") && k.includes("Shift+"));
async function fireAll(page, terminal = false) {
	const list = await entries(page), missed = [], leaked = [];
	await page.evaluate(() => { window.__ran = []; for (const id of Object.keys(keyRun)) { keyRun[id] = () => { window.__ran.push(id); }; } });
	const press = async k => { await page.evaluate(() => { window.__ran = []; }); await page.keyboard.press(pwKey(k)); return page.evaluate(() => window.__ran.slice()); };
	for (const { id, key } of list) {
		if (terminal && ctrlOnly(key)) {
			if ((await press(key)).length) leaked.push(id);
			await page.evaluate(() => { window.__focus = document.activeElement; document.activeElement?.blur(); });
			const ran = await press(key);
			if (!ran.includes(id)) missed.push(`${id} (${key}, outside the terminal) ran [${ran}]`);
			await page.evaluate(() => window.__focus?.focus());
			continue;
		}
		const ran = await press(key);
		if (!ran.includes(id)) missed.push(`${id} (${key}) ran [${ran}]`);
	}
	return { list, missed, leaked };
}

for (const [vp, viewport] of Object.entries(LAYOUTS)) {
	test(`${vp} ${viewport.width}: every global key runs its action on today's page and on the new page`, async t => {
		const old = await openOld(t, viewport), neu = await openNew(t, viewport);
		const ids = l => l.map(x => x.id).sort();
		const [lo, ln] = [await entries(old.page), await entries(neu.page)];
		assert.deepEqual(ids(lo), ids(ln), "one table on both pages");
		assert.deepEqual(lo.filter(x => !x.has).map(x => x.id), [], "today's page has an action for every entry");
		assert.deepEqual(ln.filter(x => !x.has).map(x => x.id), [], "the new page has an action for every entry");
		assert.ok(lo.length >= 40, `${lo.length} global entries`);
		// A desktop browser keeps ⌘T ⌘W ⌘1-9 ...: what the page shows there is the ⌃⇧ fallback.
		assert.equal(lo.find(x => x.id === "closeTab").key, "Ctrl+Shift+KeyW");
		const o = await fireAll(old.page), n = await fireAll(neu.page, true);
		assert.deepEqual(o.missed, [], "today's page: each key ran its action");
		assert.deepEqual(n.missed, [], "the new page, a terminal focused: each key ran its action");
		assert.deepEqual(n.leaked, [], "in a terminal no ⌃ key runs an app action");
		// ...and the palette still reaches them.
		const pal = await neu.page.evaluate(() => keyPaletteItems().map(x => x.id));
		for (const id of ["nextModel", "voice", "attach", "expandAll", "cover", "awake"]) assert.ok(pal.includes(id), `the palette lists ${id}`);
		assert.deepEqual([...old.errors, ...neu.errors], []);
	});

	test(`${vp} ${viewport.width}: on the new page the keys do their job; ⌃ keys stay the terminal's`, async t => {
		const { page, errors } = await openNew(t, viewport);
		const count = () => page.evaluate(() => window.__tabs.size), before = await count();
		await page.evaluate(() => { window.__nextModel = 0; keyRun.nextModel = () => { window.__nextModel++; }; });
		await page.keyboard.press("Control+p");
		assert.equal(await page.evaluate(() => window.__nextModel), 0, "⌃P in a terminal is the shell's");
		await page.keyboard.press("Control+Shift+KeyT");
		await page.waitForFunction(n => window.__tabs.size === n + 1, before, { timeout: 10000 });
		await page.keyboard.press("Meta+Shift+KeyP");
		await page.waitForFunction(() => typeof paletteOpenNow === "function" && paletteOpenNow(), null, { timeout: 10000 });
		const titles = await page.evaluate(() => [...document.querySelector("ninja-keys").shadowRoot.querySelectorAll("ninja-action")].map(a => a.action.title));
		for (const want of ["New tab", "Split right", "Find", "Settings"]) assert.ok(titles.includes(want), `the palette lists ${want}`);
		await page.keyboard.press("Escape");
		await page.waitForFunction(() => !paletteOpenNow());
		if (vp !== "iphone") {
			await page.keyboard.press("Meta+Shift+KeyL");
			await page.waitForFunction(() => document.body.classList.contains("hide-side"));
			await page.keyboard.press("Meta+Shift+KeyL");
			await page.keyboard.press("Meta+d");
			await page.waitForFunction(() => document.body.classList.contains("split") && document.querySelectorAll(".term.pane-a,.term.pane-b").length === 2, null, { timeout: 10000 });
			const [a, b] = await page.$$eval(".term.pane-a,.term.pane-b", els => els.map(e => e.getBoundingClientRect().toJSON()));
			assert.ok(Math.abs(a.width - b.width) < 30 && Math.abs(a.x - b.x) > 100, "two panes side by side");
			await page.keyboard.press("Meta+BracketLeft");
			await page.waitForFunction(() => document.querySelector(".term.pane-a")?.classList.contains("pane-focus"));
		}
		const n = await count();
		await page.keyboard.press("Control+Shift+KeyW");
		await page.waitForFunction(k => window.__tabs.size === k - 1, n, { timeout: 10000 });
		assert.deepEqual(errors, []);
	});
}

// 2026-12-26 (timed out once on GitHub): the terminal engine focuses itself again a moment later, which took the keyboard from
// a palette opened right after a new tab: Esc and typed text went to the shell and the palette stayed open.
test("the palette opened right after a new tab has the keyboard; closed, the new tab has it", async t => {
	const { page, errors } = await openNew(t, LAYOUTS.monitor);
	for (let i = 0; i < 4; i++) {
		const n = await page.evaluate(() => window.__tabs.size);
		await page.keyboard.press("Control+Shift+KeyT");
		await page.waitForFunction(k => window.__tabs.size === k + 1, n, { timeout: 10000, polling: 5 });
		await page.keyboard.press("Meta+Shift+KeyP");
		await page.waitForFunction(() => paletteOpenNow(), null, { timeout: 10000, polling: 5 });
		if (i % 2) {
			await page.waitForTimeout(400); // after the engine's late focus
			await page.keyboard.type("spl");
			assert.equal(await page.evaluate(() => paletteEl._search), "spl", `round ${i}: typed text goes to the palette`);
		}
		await page.keyboard.press("Escape");
		await page.waitForFunction(() => !paletteOpenNow(), null, { timeout: 3000 });
		await page.waitForFunction(() => document.activeElement?.closest?.(".term.on.kind-terminal"), null, { timeout: 3000 });
	}
	assert.deepEqual(errors, []);
});

test("a chat tab: tab keys inside it reach the new page, chat keys on the new page reach the chat", async t => {
	const page = await newPage(t, { viewport: LAYOUTS.ipad }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${newBase}/v2/#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
	await ensureTab(page);
	await page.evaluate(() => window.__openSessionAs({ id: "s1", name: "chatty" }, "chat"));
	const chat = page.frameLocator("iframe.chat-frame");
	await chat.locator("#input").waitFor({ timeout: 15000 }); // the chat page is up (a .msg may be a hidden placeholder on a slow runner)
	await chat.locator("#input").click();
	const n = await page.evaluate(() => window.__tabs.size);
	await page.keyboard.press("Control+Shift+KeyT");
	await page.waitForFunction(k => window.__tabs.size === k + 1, n, { timeout: 10000 });
	await page.evaluate(() => activate([...window.__tabs.values()].find(x => x.kind === "chat").id));
	const frame = page.frames().find(f => f.url().includes("/v1/"));
	await page.evaluate(() => document.activeElement?.blur());
	await page.keyboard.press("Control+o");
	await frame.waitForFunction(() => document.body.classList.contains("expand-all"), null, { timeout: 5000 });
	assert.deepEqual(errors, []);
});
