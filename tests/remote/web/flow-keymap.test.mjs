// @area ui-phone @speed commit
// @passes-on-base the keymap became Otty's (brook 12-13); the base cases are kept, re-keyed to the new table
// brook 2026-12-04: "⌘⇧F opens the Feed (shortcut conflict)". "One keymap table (shortcut -> action) as the single source of
// truth, used by every key handler; delete the scattered key checks. Add a test that fails if two actions share a shortcut,
// for Mac and iPad hardware keyboards (metaKey, plus how iPadOS Safari reports keys: check e.key vs e.code with Shift held,
// e.g. 'F' vs 'f')."
// brook 2026-12-13: "one keymap for phi, used by both pages through the same code", Otty's defaults plus brook's Otty config;
// keys a desktop browser keeps get a ⌃⇧ fallback, keys iPadOS keeps a ⌃ fallback; in a terminal only ⌘ keys are app keys.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const src = (await import("../../../plugins/remote/web/core/js/14-keymap.ts")).default;
const store = {};
let place = "app";
const doc = { documentElement: { classList: { contains: c => c === "is-mac-app" && place === "app" }, dataset: {} }, activeElement: null };
const nav = () => ({ userAgent: place === "ipad" ? "iPad" : "Macintosh", maxTouchPoints: 0 });
// A plugin adds its rows with keyAdd; the conflict check covers one added the same way.
const added = "keyAdd('inspector',['plug','Plug','A plugin row','global',['Meta+Shift+KeyY'],1]);";
const api = new Function("localStorage", "addEventListener", "document", "navigator", "window",
	src + added + "\nreturn {KEYMAP,keyCombo,keyMatch,keyIs,keyConflicts,keymapReset,keyExpand,keyLabel,keyText,keyShown,BROWSER_KEEPS,IPAD_KEEPS};")(
	store, undefined, doc, new Proxy({}, { get: (_, k) => nav()[k] }), { parent: null });
const ev = (o) => ({ ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, code: "", key: "", keyCode: 0, ...o });
const at = (p, f) => { place = p; try { return f(); } finally { place = "app"; } };

test("no two actions share a shortcut, fallbacks included (read keys separate from modifier keys)", () => {
	assert.deepEqual(api.keyConflicts(), []);
	const dup = [...api.KEYMAP, { id: "x", scope: "global", keys: ["Meta+Shift+KeyF"], fb: {} }];
	assert.match(api.keyConflicts(dup).join(), /Meta\+Shift\+KeyF: searchAll and x/, "the check itself catches a clash");
});

test("Otty's keys (brook 12-13), on a Mac and on an iPad hardware keyboard, whatever e.key says", () => {
	const want = {
		palette: { metaKey: true, shiftKey: true, code: "KeyP", key: "P" }, openQuickly: { metaKey: true, shiftKey: true, code: "", key: "O" },
		jumpTo: { metaKey: true, code: "KeyJ", key: "j" }, settings: { metaKey: true, code: "", key: ",", keyCode: 188 },
		newTab: { metaKey: true, code: "KeyT", key: "t" }, closeTab: { metaKey: true, code: "KeyW", key: "w" }, reopenTab: { metaKey: true, shiftKey: true, code: "KeyT", key: "T" },
		prevTab: { metaKey: true, shiftKey: true, code: "", key: "{" }, nextTab: { metaKey: true, shiftKey: true, code: "BracketRight", key: "}" },
		tabN: { metaKey: true, code: "Digit3", key: "3" }, tabsPanel: { metaKey: true, shiftKey: true, code: "KeyL", key: "L" },
		inspector: { metaKey: true, shiftKey: true, code: "KeyI", key: "I" }, nextUnread: { metaKey: true, shiftKey: true, code: "KeyU", key: "U" },
		splitRight: { metaKey: true, code: "KeyD", key: "d" }, splitDown: { metaKey: true, shiftKey: true, code: "KeyD", key: "D" },
		zoomPane: { metaKey: true, shiftKey: true, code: "Enter", key: "Enter" }, prevPane: { metaKey: true, key: "[" }, nextPane: { metaKey: true, code: "BracketRight", key: "]" },
		paneLeft: { metaKey: true, ctrlKey: true, code: "ArrowLeft", key: "ArrowLeft" }, dividerRight: { metaKey: true, shiftKey: true, code: "ArrowRight", key: "ArrowRight" },
		pageUp: { metaKey: true, code: "ArrowUp", key: "ArrowUp" }, find: { metaKey: true, code: "KeyF", key: "f" }, findNext: { metaKey: true, code: "KeyG", key: "g" },
		findPrev: { metaKey: true, shiftKey: true, code: "KeyG", key: "G" }, searchAll: { metaKey: true, shiftKey: true, code: "", key: "F" },
		textBigger: { metaKey: true, code: "Equal", key: "=" }, textSmaller: { metaKey: true, code: "Minus", key: "-" }, textReset: { metaKey: true, code: "Digit0", key: "0" },
		clear: { metaKey: true, code: "KeyK", key: "k" }, crop: { metaKey: true, shiftKey: true, code: "KeyX", key: "X" }, clip: { metaKey: true, shiftKey: true, code: "KeyV", key: "V" },
	};
	for (const [id, e] of Object.entries(want)) assert.equal(api.keyMatch(ev(e), "global"), id, JSON.stringify(e));
	assert.equal(api.keyMatch(ev({ metaKey: true, shiftKey: true, code: "KeyY", key: "Y" }), "global"), "plug");
	assert.equal(api.keyMatch(ev({ shiftKey: true, code: "Enter", key: "Enter" })), "newline", "Shift+Enter belongs to the text field");
	assert.equal(api.keyMatch(ev({ shiftKey: true, code: "Enter", key: "Enter" }), "global"), "", "no global action takes Shift+Enter");
});

test("a key the browser or iPadOS keeps has a fallback there, shown in its label; Phi.app shows the ⌘ key", () => {
	for (const p of ["browser", "ipad"]) {
		const keeps = p === "browser" ? api.BROWSER_KEEPS : api.IPAD_KEEPS;
		const bad = api.KEYMAP.filter(x => x.scope === "global" && x.keys.some(k => keeps.includes(api.keyExpand(k)[0])) && !x.fb[p]?.length).map(x => x.id);
		assert.deepEqual(bad, [], `${p}: every kept key has a fallback`);
	}
	assert.equal(api.keyLabel("closeTab"), "⌘W");
	assert.equal(at("browser", () => api.keyLabel("closeTab")), "⌃⇧W");
	assert.equal(at("ipad", () => api.keyLabel("closeTab")), "⌃W");
	assert.equal(at("browser", () => api.keyMatch(ev({ ctrlKey: true, shiftKey: true, code: "KeyT", key: "T" }), "global")), "newTab");
	assert.equal(at("ipad", () => api.keyMatch(ev({ ctrlKey: true, code: "KeyW", key: "w" }), "global")), "closeTab");
	assert.equal(api.keyMatch(ev({ ctrlKey: true, code: "KeyW", key: "w" }), "global"), "", "Phi.app: ⌃W is not close tab");
});

test("in a terminal ⌃ keys go to the terminal; ⌘ keys and ⌃⇧ fallbacks are app keys", () => {
	const ctrl = k => ev({ ctrlKey: true, code: "Key" + k, key: k.toLowerCase() });
	for (const k of ["P", "U", "M", "O", "W", "T"]) assert.equal(at("ipad", () => api.keyMatch(ctrl(k), "global", true)), "", "⌃" + k);
	assert.equal(api.keyMatch(ctrl("P"), "global"), "nextModel", "the chat page keeps ⌃P");
	assert.equal(api.keyMatch(ev({ metaKey: true, code: "KeyT", key: "t" }), "global", true), "newTab");
	assert.equal(at("browser", () => api.keyMatch(ev({ ctrlKey: true, shiftKey: true, code: "KeyW", key: "W" }), "global", true)), "closeTab");
	assert.equal(api.keyMatch(ev({ ctrlKey: true, altKey: true, code: "KeyC", key: "c" }), "global", true), "", "⌃⌥C is the terminal's too");
});

test("a Settings override cannot steal another action's key", () => {
	store.phiShortcuts = JSON.stringify({ plug: "Meta+Shift+KeyF" }); api.keymapReset();
	assert.equal(api.keyMatch(ev({ metaKey: true, shiftKey: true, code: "KeyF" }), "global"), "searchAll", "Search everywhere keeps ⌘⇧F");
	assert.deepEqual(api.keyConflicts(), []);
	store.phiShortcuts = JSON.stringify({ plug: "KeyQ" }); api.keymapReset();
	assert.equal(api.keyMatch(ev({ metaKey: true, shiftKey: true, code: "KeyQ" }), "global"), "plug", "an old letter-only override means ⌘⇧ + letter");
	store.phiShortcuts = JSON.stringify({ plug: "Ctrl+Alt+KeyJ" }); api.keymapReset();
	assert.equal(api.keyMatch(ev({ ctrlKey: true, altKey: true, code: "KeyJ" }), "global"), "plug");
	delete store.phiShortcuts; api.keymapReset();
});

test("no page script checks shortcut keys itself (they go through KEYMAP)", () => {
	const root = new URL("../../../plugins/remote/web/", import.meta.url).pathname, bad = [];
	const walk = d => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".ts") && !p.endsWith("14-keymap.ts") && !p.includes("/vendor/")) {
		const s = readFileSync(p, "utf8");
		// a modifier test next to a letter/code test = a private shortcut
		for (const m of s.matchAll(/(e\.metaKey|e\.ctrlKey|mod)&&[^;{}]{0,60}?(e\.key(\.toLowerCase\(\))?|e\.code|\bk)\s*===?\s*'(Key[A-Z]|[a-z0-9,;.=+-])'/g)) bad.push(p.slice(root.length) + ": " + m[0].slice(0, 80));
		// 12-13: the new page's keys() read e.metaKey, then compared k==='t' further on; a letter compare in a script that reads ⌘ counts too
		if (/e\.metaKey/.test(s)) for (const m of s.matchAll(/\b(k|e\.key(\.toLowerCase\(\))?)\s*===\s*'[a-z0-9]'/g)) bad.push(p.slice(root.length) + ": " + m[0]);
	} } };
	walk(root);
	assert.deepEqual(bad, []);
});

// brook 2026-12-08 / 12-13: iPadOS owns ⌘W/N/T/Q/H/Tab in web apps (the page never sees them); Phi.app and Otty use ⌘W ⌘T.
// So the table keeps Otty's ⌘ keys and every one iPadOS keeps has an iPad fallback (⌃W closes a tab there).
test("iPad: no key iPadOS keeps is the only way to an action; ⌃W closes a tab, ⌘[ ⌘] switch panes, ⌘⇧↩ zooms", () => {
	const reserved = ["Meta+KeyW", "Meta+KeyN", "Meta+KeyT", "Meta+KeyQ", "Meta+KeyH", "Meta+Tab"];
	const bad = api.KEYMAP.filter(x => x.keys.every(k => api.keyExpand(k).some(c => reserved.includes(c))) && !x.fb.ipad?.length).map(x => x.id);
	assert.deepEqual(bad, []);
	at("ipad", () => {
		assert.equal(api.keyMatch(ev({ ctrlKey: true, code: "KeyW", key: "w" })), "closeTab");
		assert.equal(api.keyMatch(ev({ metaKey: true, key: "[" })), "prevPane", "iPad with no e.code");
		assert.equal(api.keyMatch(ev({ metaKey: true, code: "BracketRight", key: "]" })), "nextPane");
		assert.equal(api.keyMatch(ev({ metaKey: true, shiftKey: true, code: "Enter", key: "Enter" })), "zoomPane");
	});
});
