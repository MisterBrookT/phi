// @area ui-phone @speed pr
// @passes-on-base repo split 3b (2026-12-10): the 4u steps moved to phi-personal (same path)
// brook 11-10: "yes, but can we add tests. so that migrating guarantee, ui behavior not changed?"
// Safety net, part 3: the main things a hand does, on iPhone 390 / iPad 1180 / Mac 1440, against the frozen fake state.
// Each script asserts the DOM result and the request the page sent; console errors must be zero throughout.
import test from "node:test";
import assert from "node:assert/strict";
import { VIEWPORTS, launch, openPage, settle, startFakeHub } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const posts = (hub, re) => hub.calls.filter(c => c.method === "POST" && re.test(c.path));

for (const vp of Object.keys(VIEWPORTS)) {
	test(`behaviour unchanged (${vp} ${VIEWPORTS[vp].width}): tap session, send, answer, keys`, async t => {
		const hub = await startFakeHub(remoteAppHtml), browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const phone = vp === "iphone";

		await t.test("tap a session opens it", async () => {
			const { page, errors, ctx } = await openPage(browser, hub, vp, { session: "work" });
			assert.equal(await page.textContent("#title"), "phi split");
			if (phone) { await page.evaluate(() => setDrawer(true)); await settle(page, 300); assert.ok(await page.evaluate(() => document.body.classList.contains("open")), "drawer opens"); }
			await page.click('#sessions [data-id="ask"]'); await settle(page);
			assert.equal(await page.textContent("#title"), "release notes");
			assert.equal(await page.evaluate(() => localStorage.phiRemoteSession), "ask");
			if (phone) assert.equal(await page.evaluate(() => document.body.classList.contains("open")), false, "drawer closes");
			assert.deepEqual(errors, []); await ctx.close();
		});

		await t.test("send a message posts the prompt and clears the box", async () => {
			const { page, errors, ctx } = await openPage(browser, hub, vp, { session: "work" });
			await page.fill("#input", "hello net"); if (await page.isVisible("#send")) await page.click("#send"); else await page.evaluate(() => document.getElementById("form").requestSubmit()); await settle(page);
			const p = posts(hub, /\/api\/sessions\/work\/prompt$/).at(-1);
			assert.ok(p, "prompt sent"); assert.equal(JSON.parse(p.body).text, "hello net");
			assert.equal(await page.inputValue("#input"), "");
			assert.match(await page.textContent("#steers, #messages"), /hello net/);
			assert.deepEqual(errors, []); await ctx.close();
		});

		await t.test("answer a question sends the picked option", async () => {
			const { page, errors, ctx } = await openPage(browser, hub, vp, { session: "ask" });
			assert.match(await page.textContent(".ask"), /Which version number\?/);
			await page.click('.ask [data-answer="0.8.0"]'); await settle(page, 300);
			const a = posts(hub, /\/api\/sessions\/ask\/action$/).map(c => JSON.parse(c.body)).find(b => b.action === "answer");
			assert.deepEqual(a, { action: "answer", value: "0.8.0" });
			assert.deepEqual(errors, []); await ctx.close();
		});

		await t.test("keyboard: ⌘⇧O opens the switcher, Esc closes, ⌘, opens settings, Ctrl+O expands tools", async () => {
			const { page, errors, ctx } = await openPage(browser, hub, vp, { session: "work" });
			await page.keyboard.press("Meta+Shift+KeyO"); await settle(page, 300);
			assert.equal(await page.isVisible("#switcher"), true, "switcher open");
			await page.keyboard.type("release"); await settle(page, 200);
			assert.match(await page.textContent("#switcherList"), /release notes/);
			await page.keyboard.press("Escape"); await settle(page, 300);
			assert.equal(await page.isHidden("#switcher"), true, "switcher closed");
			await page.keyboard.press("Meta+Comma"); await settle(page, 300);
			assert.equal(await page.textContent("#sheetTitle"), "Settings");
			await page.keyboard.press("Escape"); await settle(page, 300);
			const was = await page.evaluate(() => document.body.classList.contains("expand-all"));
			await page.keyboard.press("Control+o"); await settle(page, 200);
			assert.equal(await page.evaluate(() => document.body.classList.contains("expand-all")), !was, "Ctrl+O toggles expand-all");
			assert.deepEqual(errors, []); await ctx.close();
		});
	});
}
