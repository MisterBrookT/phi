// @area ui-phone @speed pr
// brook 2027-01-02: phi and its add-on are to be fully apart. An add-on's page pieces may use what page-contract.json names, and nothing else,
// so phi may change the rest of its page at any time. Rule: the real page, without any add-on, has all of it:
// - every name is there once the script has run, every id is in the page, every style variable has a value in light and in dark;
// - every class in it is styled by the page's own rules, so an add-on that wears it looks as the page does;
// - every hook is called by the page; a piece is put at every place. Only the place's name works, so phi may move or rename its files.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { settle, startFakeHub } from "../../helpers/ui-net.mjs";

const { allCss, allJs, remoteAppHtml, withPlugins } = await import("../../../plugins/remote/web/build.ts");
const contract = JSON.parse(readFileSync(new URL("../../../plugins/remote/web/page-contract.json", import.meta.url), "utf8"));
useBrowser();

test("every place is a piece of the page, found by its name only", () => {
	for (const [place, file] of Object.entries(contract.places)) {
		const base = place.startsWith("style:") ? allCss : allJs, at = base.findIndex(p => p[1] === file);
		assert.ok(at >= 0, `${place}: no piece ${file}`);
		const put = after => withPlugins(base, [{ feature: "x", file: "x/new", after, text: "" }]);
		assert.equal(put(place)[at + 1][1], "x/new", place); assert.throws(() => put(file), /no place/, file);
	}
});

test("the page calls every hook", () => {
	const js = allJs.map(p => p[2]).join("\n");
	assert.deepEqual(contract.hooks.filter(h => !new RegExp(`hooks\\.run\\(['"]${h}['"]`).test(js)), []);
});

for (const colorScheme of ["light", "dark"]) test(`${colorScheme}: every name, id, class and style variable is on the page`, async t => {
	const hub = await startFakeHub(remoteAppHtml); t.after(() => hub.close());
	const page = await newPage(t, { viewport: { width: 402, height: 874 }, colorScheme });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`); await settle(page);
	const missing = await page.evaluate(c => {
		const has = n => { try { return (0, eval)(`typeof ${n}`) !== "undefined"; } catch { return false; } }, root = getComputedStyle(document.documentElement), body = getComputedStyle(document.body);
		const styled = new Set(), read = rules => { for (const r of rules) { for (const m of (r.selectorText ?? "").matchAll(/\.([\w-]+)/g)) styled.add(m[1]); if (r.cssRules) read(r.cssRules); } };
		for (const s of document.styleSheets) read(s.cssRules);
		return { names: c.names.filter(n => !has(n)), ids: c.ids.filter(i => !document.getElementById(i)), classes: c.classes.filter(k => !styled.has(k)), vars: c.vars.filter(v => !(root.getPropertyValue(v) || body.getPropertyValue(v)).trim()) };
	}, contract);
	assert.deepEqual(missing, { names: [], ids: [], classes: [], vars: [] });
});
