// @area ui-phone @speed pr
// @passes-on-base 12-13 inspector PR 3: a section shows only in a tab whose config names it, so the fixture adds fake/dup to the first tab
// was: new rule (12-13): the duplicate came from the personal 4u section, not in the base alone; the fake "Dup" section proves the check catches it
// brook 2026-12-13: the inspector showed a small header '4u' and right under it a fold button '4u 27 ⌄', 4u twice.
// Rule: each inspector section has one header, its own h2. The first visible element after the h2 never repeats the
// h2's text (no second title, no fold button naming the section again). Any plugin section added via inspSection obeys it.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");

test("inspector sections (monitor 1920): the line under each h2 does not repeat the h2", async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.evaluate(() => {
		const good = document.createElement("div"); good.innerHTML = "<p>first row</p><p>second row</p>";
		inspSection("fake", "Fake", "inspFake", good);
		const dup = document.createElement("div"); dup.innerHTML = "<button>Dup 3</button><p>row</p>";
		inspSection("dup", "Dup", "inspDup", dup);
		inspApply([{ name: "Info", icon: "info", sections: ["info", "helpers", "cron", "todo", "fake", "dup"] }, { name: "Files", icon: "folder", sections: ["files"] }]);
	});
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	const found = await page.evaluate(() => {
		const shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
		const out = [];
		for (const s of document.querySelectorAll(".inspector section, #inspector section")) {
			const h = s.querySelector(":scope>h2"); if (!h || !shown(s) || !shown(h)) continue;
			const ht = h.textContent.trim();
			const after = [...s.querySelectorAll("*")].filter(e => (h.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) && !h.contains(e) && shown(e) && e.textContent.trim());
			// the innermost first visible element: the first element whose text is its own
			const first = after.find(e => ![...e.children].some(c => shown(c) && c.textContent.trim())) || after[0];
			out.push({ id: s.id, ht, next: first ? first.textContent.trim() : "" });
		}
		return out;
	});
	const ids = found.map(f => f.id);
	assert.ok(ids.includes("inspFake"), `the fake section shows: ${ids}`);
	assert.ok(ids.length >= 3, `base sections show too: ${ids}`);
	const bad = found.filter(f => f.ht && f.next.startsWith(f.ht));
	assert.deepEqual(bad.map(f => f.id), ["inspDup"], "only the deliberately bad section repeats its header (the check catches it)");
	assert.deepEqual(errors, []);
});
