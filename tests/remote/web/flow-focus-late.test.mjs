// @area ui-phone @speed pr
// 2026-12-26, CI run 51950888004 (flow-files-tab: "Shift+Enter = newline with Files open"): a panel opened by a key focuses its
// first button 60 ms later (soon()). When brook had gone to the message box by then, it took the keys from him: they went to a
// file's button, and Enter opened that file.
// Rule: a late focus is dropped when a text box got the focus after the panel was opened. When nothing did, the panel still gets
// it. Files opened while he types leaves the focus in the box (brook 12-04). One case per layout.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
for (const [layout, viewport, touch] of [["iPhone", { width: 402, height: 874 }, true], ["iPad", { width: 1180, height: 820 }, true], ["monitor", { width: 1920, height: 1080 }, false]]) {
	test(`${layout}: a panel that opens does not take the keyboard from the message box`, async t => {
		const hub = await startFakeHub(remoteAppHtml), browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		hub.extra = { "/api/sessions/work/files": () => ({ path: "/tmp/w", home: "/tmp/w", parent: "", entries: [{ name: "notes.md", path: "/tmp/w/notes.md", kind: "markdown", size: 120 }] }) };
		const page = await (await browser.newContext({ viewport, hasTouch: touch, reducedMotion: "reduce" })).newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`); await settle(page);
		const at = () => page.evaluate(() => { const a = document.activeElement; return a?.id === "input" ? "message box" : a?.closest("#filesPanel") ? "files" : a?.tagName; });
		/** Open Files, then (with `then`) go to the message box in the same moment. -> where the focus is 200 ms later. */
		const after = async then => { await page.evaluate(then => { setFiles(false); document.activeElement?.blur(); setFiles(true); if (then) $("input").focus(); }, then); await page.waitForTimeout(200); return at(); };
		await after(false); // the list is loaded once
		assert.equal(await after(true), "message box", "he went to the box after opening Files");
		assert.equal(await after(false), "files", "nobody took the focus: Files gets it");
		await page.evaluate(() => { setFiles(false); $("input").focus(); });
		await page.keyboard.press("Meta+KeyE"); await page.waitForTimeout(200);
		assert.equal(await at(), "message box", "opened by its key while typing: he keeps typing (brook 12-04)");
		// After a dialog the iPhone puts the cursor back in the message box by itself: Files takes the focus back (CI run of #392).
		for (const [what, name] of [["New file, Cancel", null], ["New file refused", "notes.md"]]) {
			await page.evaluate(name => { const back = () => setTimeout(() => $("input").focus()); window.prompt = () => { back(); return name; }; window.alert = () => { window.alerted = true; back(); }; window.alerted = false; }, name);
			await page.evaluate(() => $("newFile").click());
			if (name) await page.waitForFunction(() => window.alerted);
			await page.waitForTimeout(250); assert.equal(await at(), "files", what);
		}
	});
}
