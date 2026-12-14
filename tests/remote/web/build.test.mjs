// brook 11-10: experiments are boxed so they can't break chat (plan ~/Desktop/phi-remote-layout.md, step 8).
// @area ui-phone @speed pr
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// With every exp-* switched off, the page loads with no errors and a message can still be sent.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, openPage, settle, startFakeHub } from "../../helpers/ui-net.mjs";

test("all experiments off: chat loads and sends, no page errors", async () => {
	const { buildPage } = await import("../../../plugins/remote/web/build.ts");
	const features = (await import("../../../plugins/remote/web/features.json", { with: { type: "json" } })).default;
	const sw = Object.fromEntries(Object.keys(features).map(k => [k, !k.startsWith("exp-")]));
	const hub = await startFakeHub(buildPage(sw)), browser = await launch();
	try {
		for (const session of ["work", "empty", "phi-foryou"]) {
			const { page, errors, ctx } = await openPage(browser, hub, "iphone", { session });
			if (session === "work") {
				await page.fill("#input", "hello off"); if (await page.isVisible("#send")) await page.click("#send"); else await page.evaluate(() => document.getElementById("form").requestSubmit()); await settle(page);
				assert.ok(hub.calls.some(c => c.method === "POST" && c.body.includes("hello off")), "prompt posted " + errors.join(" / "));
			}
			await settle(page, 200);
			assert.deepEqual(errors, [], session);
			await ctx.close();
		}
	} finally { await browser.close(); await hub.close?.(); }
});
