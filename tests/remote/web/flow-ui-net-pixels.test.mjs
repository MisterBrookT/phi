// @area ui-phone @speed nightly @real
// brook 11-10: "yes, but can we add tests. so that migrating guarantee, ui behavior not changed?"
// Safety net for the web/core + web/features split: 9 key views x iPhone 390 / iPad 1180 / Mac 1440, painted from a frozen
// state (tests/fixtures/ui-baseline/state.json) with a fixed clock, and compared pixel by pixel with the baselines recorded
// on main before the move. Threshold 0. Re-recorded 12-27, list, chat and composer: a chat at its end stands on a whole pixel, so its rows are up to 1 px lower (the steady steps line). Re-recorded 12-27 once more, every iPad and Mac view and the iPhone's list: one top line, the small icons of the Mac hidden without the mouse, the inspector's picker without a box (brook: "the height alignment of sidebar, main page, and inspector"); in the iPhone's list only the edges of the row menu's dots, by at most 4 of 255, as the list's head no longer scrolls with it. Re-recorded 12-27, all sizes: Spaces gone (#421), the edges of the chat's blocks (#420), the iPad and a browser look like the Mac app (#428), the + for a browser tab (#430). Re-recorded 12-26: on the iPhone his messages are bubbles (Phi next); the iPad and Mac pictures are again those from before it (brook wants that look). Re-recorded 12-19: the "+ Space" sidebar row (Spaces, #84). 12-11: the Otty look (#248), base alone (no 4u, PHI_PACKAGES=""). Re-recorded 12-13: the inspector's Info tab (#260) and the one-line composer pill; 12-14: the inspector Board tab (#305) (#286). 12-16: plain sidebar rows and Otty's 26x24 header buttons (ui-plain; the sidebar box only, x 12-228 y 28-302). 12-26: the iPhone title bar has the Sessions button and is 44 px high (5 iphone views, all but list). 12-27: the inspector's + (Mac: 36 px beside the picker; iPad: at the end of the tab row, whose labels are smoothed a little differently now that the row can scroll). Re-record ONLY on purpose: PHI_UI_RECORD=1 node --test tests/remote/web/flow-ui-net-pixels.test.mjs
// Re-recorded 2027-01-02, list, chat and composer: the Copy button on code and quote blocks is gone (brook), and the empty line it had.
// Re-recorded 12-28, every view with the session list (#461): phi alone has its own row style now, so the folder line, the mark and the ⋯ are muted.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { FIX, VIEWPORTS, VIEWS, launch, openPage, pixelDiff, settle, shot, startFakeHub } from "../../helpers/ui-net.mjs";

const RECORD = process.env.PHI_UI_RECORD === "1", OUT = process.env.PHI_UI_OUT;
const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");

for (const vp of Object.keys(VIEWPORTS)) {
	test(`pixels unchanged (${vp} ${VIEWPORTS[vp].width})`, async t => {
		const hub = await startFakeHub(remoteAppHtml), browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const diffs = [];
		for (const [name, v] of Object.entries(VIEWS)) {
			const { page, errors, ctx } = await openPage(browser, hub, vp, v);
			if (v.go) await v.go(page, vp);
			await settle(page);
			const png = await shot(page), file = new URL(`${vp}-${name}.png`, FIX);
			if (OUT) { mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/${vp}-${name}.png`, png); }
			if (RECORD || !existsSync(file)) writeFileSync(file, png);
			else {
				// No retake: the flake (iphone composer 22-25 px) was partial raster, off in launch() (helpers/ui-net.mjs).
				const d = await pixelDiff(page, readFileSync(file), png);
				if (d.n !== 0) diffs.push(`${name}: ${d.size ? "size changed" : d.n + " px"}`);
			}
			assert.deepEqual(errors, [], `${vp} ${name}: no console errors`);
			await ctx.close();
		}
		assert.deepEqual(diffs, [], `${vp}: views that changed`);
	});
}

// brook 2026-11-20 ("find the cause and fix it"): the composer flake was Chromium partial raster; the shared browser
// rasters whole tiles, so the same view is the same pixels at any moment.
test("the pixel browser rasters whole tiles (no partial raster)", async () => {
	const src = readFileSync(new URL("../../helpers/ui-net.mjs", import.meta.url), "utf8");
	assert.match(src, /launch = \(\) => chromium\.launch\(\{ args: \[[^\]]*"--disable-partial-raster"/);
});
