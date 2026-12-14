// @area ui-phone @speed pr
// brook 2026-12-12 (page plan step 3): "the Otty 'Glass Dark' style across the new page: colours, glass panels, sidebar, tab
// strip, type. Style only; no behaviour change; the old page stays as is."
// Rule: at 402, 1180 and 1920 on /v2/ in Glass Dark, every tab kind follows the look: the sidebar shows a web tab with the web
// icon and a file tab with the file icon (Lucide globe and file, brook 12-13), a terminal tab with none; a chat or web page (an opaque page of its own) sits in a rounded glass pane on wide
// screens and flush on the phone; menus and the settings sheet are frosted glass panels; file previews use the theme's text
// and accent colours. Writes ~/.phi/shots/style-<width>.png when PHI_SHOTS=1.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "phi-pagelook-")));
process.env.STATE_EVENTS = join(dir, "events");
writeFileSync(join(dir, "notes.md"), "# Notes\n\nA [link](https://example.com).\n");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "g".repeat(32), browser = useBrowser();
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

const css = (page, sel, props) => page.evaluate(([s, ps]) => { const el = document.querySelector(s); if (!el) return null; const c = getComputedStyle(el); return Object.fromEntries(ps.map(p => [p, c.getPropertyValue(p)])); }, [sel, props]);
/** The sidebar row of a tab, read in one step (the rows redraw on each poll). */
const rowIcon = (page, id) => page.waitForFunction(id => document.querySelector(`#rows .row[data-id="${id}"] .kind-ic svg`)?.innerHTML, id, { timeout: 10000 }).then(h => h.jsonValue());
const show = (page, id) => page.evaluate(id => { window.__tabs.get(id) && document.querySelector(`#rows .row[data-id="${id}"]`)?.click(); }, id);

for (const [device, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${device} ${viewport.width}: every tab kind, menus and settings follow Glass Dark`, async t => {
		const page = await newPage(t, { viewport, colorScheme: "dark" }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}/v2/#token=${token}`);
		await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
		const wide = viewport.width > 700;
		const ids = await page.evaluate(async p => {
			const term = (await window.__newTab({ cwd: "/tmp" })).id;
			await openPath(p);
			await window.__openWeb("http://[::1]:9/page", "framed");
			const chat = (await window.__newTab({ session: "S-look", name: "look" }, "chat")).id;
			const byKind = k => [...window.__tabs.values()].filter(x => x.kind === k).pop()?.id;
			return { term, file: byKind("file"), web: byKind("web"), chat };
		}, join(dir, "notes.md"));
		// Sidebar icons by kind.
		assert.match(await rowIcon(page, ids.web), /M2 12h20/, "web tab has Lucide's globe");
		assert.match(await rowIcon(page, ids.file), /M14 2v5a1 1 0 0 0 1 1h5/, "file tab has Lucide's file");
		assert.equal(await page.locator(`#rows .row[data-id="${ids.term}"] svg`).count(), 0, "a terminal row is its plain name");
		// Chat: a rounded glass pane on wide screens, flush on the phone.
		await show(page, ids.chat);
		const chat = await css(page, `.term.kind-chat[data-id="${ids.chat}"]`, ["border-top-left-radius", "top"]);
		assert.equal(chat["border-top-left-radius"], wide ? "12px" : "0px");
		// Web: the address is a rounded field; the page box is a glass pane on wide screens.
		await show(page, ids.web);
		await page.waitForSelector(`.term.kind-web[data-id="${ids.web}"].on .web-box`);
		const url = await css(page, `.term[data-id="${ids.web}"] .web-url`, ["border-top-left-radius", "background-color"]);
		assert.equal(url["border-top-left-radius"], "8px");
		assert.equal(url["background-color"], "rgba(255, 255, 255, 0.08)");
		assert.equal((await css(page, `.term[data-id="${ids.web}"] .web-box`, ["border-top-left-radius"]))["border-top-left-radius"], wide ? "12px" : "0px");
		// File: preview text and links in the theme's colours.
		await show(page, ids.file);
		await page.waitForSelector(`.term[data-id="${ids.file}"] .pv-doc a`, { timeout: 10000 });
		assert.equal((await css(page, `.term[data-id="${ids.file}"] .pv-doc`, ["color"])).color, "rgb(247, 248, 255)");
		assert.equal((await css(page, `.term[data-id="${ids.file}"] .pv-doc a`, ["color"])).color, "rgb(180, 217, 121)");
		if (process.env.PHI_SHOTS) await page.screenshot({ path: join(homedir(), ".phi/shots", `style-${viewport.width}.png`) });
		// Menus: frosted glass. Settings (12-13): the shared component, Otty's opaque window.
		if (wide) {
			await page.locator(`#rows .row[data-id="${ids.term}"]`).click({ button: "right" });
			const menu = await css(page, ".menu", ["backdrop-filter", "background-color"]);
			assert.match(menu["backdrop-filter"], /blur\(24px\)/);
			assert.equal(menu["background-color"], "rgba(52, 57, 68, 0.78)");
			await page.keyboard.press("Escape"); await page.mouse.click(viewport.width / 2, viewport.height / 2);
		}
		await page.click("#btn-settings");
		await page.locator("#settings .set-root").waitFor();
		assert.equal((await css(page, "#settings .sheet", ["border-top-left-radius"]))["border-top-left-radius"], "12px");
		assert.deepEqual(errors, []);
	});
}
