// @area ui-phone @speed pr
// @passes-on-base --depth (a nested sidebar row, set per row) joins the run-time variables; the rule is unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged; 12-13 inspector PR 3: section headers (h2) are left out of the one-size check, the Info section always shows one
// brook 2026-12-05: "follow Otty's own theme system and make it configurable, instead of our hand-copied global style.
// 1) Theme source = Otty's real theme files: .ottytheme (TOML) ... Write one loader that maps these sections onto our CSS
// variables (a documented table in docs), so any Otty theme renders. Use a mature TOML parser. 2) the hub ... serves the
// list; the Settings theme picker lists them (Auto picks glass-light/glass-dark by default, configurable:
// remote.theme.light / remote.theme.dark in ~/.phi/config.json). Delete the old JSON theme path. 3) Window material: map
// material=glass to the theme's tint colour without backdrop-filter. details-panel/sidebar 'background = none' +
// 'border-right = none' => they sit on the window surface, no divider; other themes keep their own panel colours.
// 4) Review every UI element against the theme ... the one font size applies everywhere incl. the inspector. Extend the
// no-literal test to cover any remaining CSS/JS-inlined styles."
// brook 12-05 (later): "ship and list only two themes: glass-light and glass-dark ... Picker: Auto, Glass Light, Glass Dark.
// Adding a theme later = drop another .ottytheme file into the repo folder. The third-theme test uses a test fixture."
// @passes-on-base only adds the preload test-run already gives; a bare node --test now matches CI
// brook 2026-12-14 (a local run matches CI): load the hermetic env here too, so a bare `node --test` never sees this Mac's ~/.phi.
import '../../helpers/hermetic.mjs';
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { defaultsTable, rgba, themeCss, themeVars } from "../../../plugins/remote/web/core/css/00-theme.ts";
import { allCss as cssPieces, allJs as jsPieces } from "../../../plugins/remote/web/build.ts";
import { parseTheme, themeFiles, themeTexts } from "../../../plugins/remote/web/themes/index.ts";
import { autoThemes } from "../../../plugins/remote/web/themes/theme-hub.ts";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

const dir = new URL("../../../plugins/remote/web/themes/", import.meta.url);
const files = readdirSync(dir).filter(f => f.endsWith(".ottytheme")).map(f => f.slice(0, -10)).sort();
const fixture = parseTheme(readFileSync(new URL("../../fixtures/themes/plain-paper.ottytheme", import.meta.url), "utf8"));
const declared = css => new Set([...css.matchAll(/(--[a-z0-9-]+):/g)].map(m => m[1]));
const roles = cssPieces.find(p => p[1] === "core/css/00-theme.ts")[2].match(/:root\{[^}]*\}/)[0];
// brook 2026-12-10 (repo split PR 1b): a plugin defines its own colours in a :root block of its CSS piece (4u: palette-src-*, hues).
const pluginRoots = cssPieces.filter(p => !p[1].startsWith("core/")).map(p => p[2].match(/^:root\{[^}]*\}/)?.[0] || "").join("");
// var(--x) in the CSS, and var(--x-'+i+') built in scripts (job hues, gradients): every index the loader must define.
const pageVars = [...new Set([...cssPieces, ...jsPieces].flatMap(p => [...p[2].matchAll(/var\((--[a-z0-9-]+)/g)].map(m => m[1])))].filter(v => !v.endsWith("-"))
	.concat(jsPieces.some(p => p[2].includes("--palette-hue-")) ? [0, 1, 2, 3, 4, 5, 6, 7].map(i => `--palette-hue-${i}`).concat([0, 1, 2, 3, 4, 5, 6].flatMap(i => [`--palette-grad-${i}-a`, `--palette-grad-${i}-b`])) : []);
// Variables the page sets itself at run time (layout widths, keyboard, per-item hue), not theme values.
const runtime = new Set(["--size", "--h", "--text-x", "--keyboard-offset", "--side-w", "--files-w", "--insp-w", "--web-w", "--set-card", "--set-ctl", "--set-sep", "--you", "--doing", "--depth"]); // --depth: a nested sidebar row (core/js/07-side-model.ts)

test("exactly Glass Light, Glass Dark and Floating Card ship, with the Worker list matching", () => {
	for (const t of Object.values(themeTexts)) assert.doesNotMatch(t, /author\s*=\s*"Otty"/, "brook 12-09: Otty's themes have no license");
	assert.deepEqual(files, ["floating-card", "glass-dark", "glass-light"]);
	assert.deepEqual(Object.keys(themeFiles).sort(), files);
	assert.equal(themeFiles["floating-card"].meta.name, "Floating Card");
	const worker = readFileSync(new URL("files.worker.ts", dir), "utf8");
	assert.deepEqual([...worker.matchAll(/from "\.\/([\w-]+)\.ottytheme"/g)].map(m => m[1]).sort(), files, "themes/files.worker.ts imports every .ottytheme");
	assert.deepEqual([...worker.matchAll(/"([\w-]+)": \w+/g)].map(m => m[1]).sort(), files);
	assert.ok(Object.values(themeTexts).every(x => x.includes("[meta]")));
	assert.equal(themeFiles["glass-light"].meta.mode, "light"); assert.equal(themeFiles["glass-dark"].meta.mode, "dark"); assert.equal(themeFiles["floating-card"].meta.mode, "light");
	const dark = themeVars(themeFiles["glass-dark"]), card = themeVars(themeFiles["floating-card"]);
	assert.equal(dark["--mac-card-radius"], "0px"); assert.equal(dark["--mac-card-shadow"], "none");
	assert.equal(card["--mac-card-radius"], "12px"); assert.notEqual(card["--mac-card-shadow"], "none"); assert.equal(themeFiles["floating-card"].meta.mode, "light");
	assert.deepEqual(readdirSync(dir).filter(f => f.endsWith(".json")), [], "no JSON theme path left");
});

test("each theme (and an empty one, and the fixture) defines every theme variable the page reads; defaults come from one table", () => {
	const need = pageVars.filter(v => !runtime.has(v));
	assert.ok(need.length > 60, `the page reads its look from theme variables (${need.length})`);
	const have = vars => new Set([...Object.keys(vars), ...declared(roles), ...declared(pluginRoots)]);
	for (const [name, t] of [...Object.entries(themeFiles), ["empty", {}], ["empty-dark", { meta: { mode: "dark" } }], ["fixture", fixture]]) {
		const h = have(themeVars(t));
		assert.deepEqual(need.filter(v => !h.has(v)), [], `${name} misses`);
	}
	const empty = themeVars({});
	assert.equal(empty["--text"], defaultsTable.text[0].toUpperCase(), "a missing section falls back to the defaults table");
});

test("glass themes: sidebar and details panel paint the window surface with no divider; the fixture keeps its own colours", () => {
	for (const n of ["glass-light", "glass-dark"]) {
		const v = themeVars(themeFiles[n]);
		assert.equal(v["--sidebar-background"], v["--window-surface"], n); assert.equal(v["--details-background"], v["--window-surface"], n);
		assert.equal(v["--sidebar-border"], "none", n); assert.equal(v["--details-border"], "none", n);
	}
	const f = themeVars(fixture);
	assert.equal(f["--sidebar-background"], "#EDEBE4"); assert.equal(f["--details-background"], "#E6E3DA");
	assert.equal(f["--sidebar-border"], "1px solid #E0DFD5");
	assert.equal(f["--details-border"], "1px solid #E0DFD5", "[details-panel] inherits from [sidebar] per key (Otty)");
	assert.match(f["--font-ui-list"], /^Inter,/);
});

test("Auto targets come from config remote.theme.light / remote.theme.dark, default glass-light / glass-dark", () => {
	assert.deepEqual(autoThemes({}), { light: "glass-light", dark: "glass-dark" });
	assert.deepEqual(autoThemes({ remote: { theme: { light: "glass-dark", dark: "nope" } } }), { light: "glass-dark", dark: "glass-dark" });
});

test("no colour, font, blur or px font size literal in the page CSS or the CSS the scripts inline, outside the theme loader", () => {
	const bad = [];
	for (const [, file] of [...cssPieces, ...jsPieces]) {
		if (file === "core/css/00-theme.ts" || file === "foryou/web/css/00-foryou-colours.ts") continue; // the theme loader, and 4u's own colour defaults
		const src = readFileSync(new URL(/^(core|features)\//.test(file) ? `../../../plugins/remote/web/${file}` : `../../../plugins/${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
		for (const m of src.matchAll(/#[0-9a-fA-F]{3,8}\b(?![\w-]*[({])|\brgba?\(|\bhsla?\(\s*\d|font-family:\s*(?!var\(|inherit)[^;}'"]+|font:[^;}]*?(monospace|serif|system-ui|Georgia|Menlo)|prefers-color-scheme:\s*dark\)\s*\{|backdrop-filter:\s*(?!none|var)[^;}]+|font(?:-size)?:[^;}'"]*?\b\d[\d.]*(px|pt|rem)|\bbackground:\s*(white|black)\b|fillStyle\s*=\s*['"]#/g)) {
			const at = src.slice(Math.max(0, m.index - 30), m.index + 40);
			if (/^#/.test(m[0]) && !/['"(:,\s]$/.test(src.slice(m.index - 1, m.index))) continue; // an id selector
			if (/^#/.test(m[0]) && /['"]#[\w-]+\s|querySelector|closest\(|\$\(['"]#/.test(src.slice(Math.max(0, m.index - 20), m.index + 12)) && !/['"]#[0-9a-fA-F]{3,8}['"]/.test(src.slice(m.index - 1, m.index + 10))) continue;
			bad.push(`${file}: ${at.replace(/\s+/g, " ")}`);
		}
	}
	assert.deepEqual(bad, []);
});

const messages = [
	{ id: "u", role: "user", text: "which branches?" },
	{ id: "a", role: "assistant", text: "", tools: [{ id: "t1", name: "bash", call: "$ git branch -r", input: "{}", output: "a\nb", preview: "a\nb", ms: 2800 }] },
	{ id: "b", role: "assistant", text: "phi is on it.", html: "<h2>Plan</h2><p>phi is on it.</p><pre><code>code</code></pre>" },
];
async function open(t, viewport, scheme, extra = {}) {
	const tk = "o".repeat(32), hub = await startRemoteHub({ token: tk, port: 0, ...extra }), browser = await chromium.launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${tk}` }, body: JSON.stringify({ name: "learn", named: true, cwd: "/tmp", busy: false, messages, helpers: [{ id: "h1", agent: "worker", task: "look", line: "reading", running: true }] }) });
	const page = await browser.newPage({ viewport, colorScheme: scheme, hasTouch: viewport.width < 1900 });
	const errors = []; page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; localStorage.phiWs = JSON.stringify({ insp: true, inspTab: "inspector", tabs: {} }); });
	await page.goto(`${base}/#token=${tk}`);
	await page.getByText("phi is on it.").waitFor();
	return { page, errors, base, tk };
}
const look = page => page.evaluate(() => {
	const cs = s => getComputedStyle(document.querySelector(s)), insp = document.querySelector(".inspector");
	const texts = []; for (const el of insp.querySelectorAll("*")) if (el.tagName !== "H2" /* small muted headers on wide screens: flow-otty-look */ && el.getClientRects().length && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) texts.push(getComputedStyle(el).fontSize);
	return { theme: document.documentElement.dataset.theme, app: cs(".app").backgroundColor, list: cs(".list").backgroundColor, listBorder: cs(".list").borderRightStyle,
		insp: cs(".inspector").backgroundColor, inspBorder: cs(".inspector").borderLeftStyle, inspHidden: insp.hidden, blur: cs(".app").backdropFilter + cs(".list").backdropFilter + cs(".inspector").backdropFilter,
		inspSizes: [...new Set(texts)], chatSize: cs(".assistant .bubble").fontSize };
});
const rgb = hex => { const [r, g, b] = rgba(hex); return `rgb(${r}, ${g}, ${b})`; };

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	for (const scheme of ["light", "dark"]) {
		test(`${layout} ${viewport.width} ${scheme}: Auto = glass-${scheme}; one surface, no blur, no divider; one font size in the inspector`, async t => {
			const { page, errors } = await open(t, viewport, scheme);
			const v = themeVars(themeFiles[`glass-${scheme}`]);
			const s = await look(page);
			assert.equal(s.theme, `glass-${scheme}`, "Auto follows the system");
			assert.equal(s.app, rgb(v["--window-surface"]), "window = the glass tint, opaque");
			assert.equal(s.blur.replace(/none/g, ""), "", "no backdrop-filter");
			if (layout !== "iPhone") {
				assert.equal(s.list, s.app, "sidebar sits on the window surface"); assert.equal(s.listBorder, "none");
				assert.equal(s.inspHidden, false); assert.equal(s.insp, s.app, "inspector sits on the window surface"); assert.equal(s.inspBorder, "none");
			}
			if (!s.inspHidden) assert.deepEqual(s.inspSizes, ["13px"], "inspector text: one size, one step below the chat (decisions.md 2026-12-08 compact side panels)");
			assert.equal(s.chatSize, "14px");
			await page.evaluate(() => { localStorage.phiFontSize = "17"; applyAppearance(); });
			if (!s.inspHidden) assert.deepEqual((await look(page)).inspSizes, ["16px"], "the setting moves the inspector too");
			await page.evaluate(() => { delete localStorage.phiFontSize; applyAppearance(); });
			if (viewport.width > 1000) await page.screenshot({ path: `.shots/theme-glass-${scheme}-${viewport.width}.png` });
			assert.deepEqual(errors, []);
		});
	}
}

for (const viewport of [{ width: 402, height: 874 }, { width: 1180, height: 820 }, { width: 1920, height: 1080 }]) {
	test(`${viewport.width}: a third Otty theme (fixture) renders with its own sidebar and inspector colours and dividers`, async t => {
		const { page, errors } = await open(t, viewport, "light");
		const css = themeCss("x", { x: fixture });
		await page.evaluate(css => { const st = document.createElement("style"); st.textContent = `:root[data-theme="plain-paper"]{${css}}`; document.head.append(st); document.documentElement.dataset.theme = "plain-paper"; }, css);
		const s = await look(page);
		if (viewport.width > 760) {
			assert.equal(s.list, "rgb(237, 235, 228)"); assert.equal(s.listBorder, "solid");
			assert.equal(s.insp, "rgb(230, 227, 218)"); assert.equal(s.inspBorder, "solid");
			assert.notEqual(s.insp, s.app);
		}
		if (viewport.width > 1000) await page.screenshot({ path: `.shots/theme-plain-paper-${viewport.width}.png` });
		assert.deepEqual(errors, []);
	});
}

test("Settings > Appearance: Auto, Glass Light, Glass Dark, Floating Card; a choice sticks; Auto targets come from the Mac", async t => {
	const { page, base, tk } = await open(t, { width: 1180, height: 820 }, "light");
	assert.deepEqual(await (await fetch(`${base}/api/theme`, { headers: { authorization: `Bearer ${tk}` } })).json(), autoThemes(), "the hub serves Auto's pair");
	await page.evaluate(() => showAppearance());
	const sheet = page.getByRole("dialog", { name: "Settings" });
	await sheet.locator('[data-set-nav="look"]').click();
	// 12-13 shared Settings restyle: the theme is Otty's select pill.
	const pick = sheet.getByRole("combobox", { name: "Theme" });
	assert.deepEqual(await pick.locator("option").allInnerTexts(), ["Auto", "Floating Card", "Glass Dark", "Glass Light"]);
	assert.equal(await sheet.getByRole("radiogroup", { name: "Light or dark" }).count(), 0, "the theme carries its mode");
	assert.equal(await pick.inputValue(), "auto");
	await pick.selectOption("glass-dark");
	assert.deepEqual(await page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.documentElement).colorScheme]), ["glass-dark", "dark"]);
	await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.theme === "glass-dark");
	await page.evaluate(() => { delete localStorage.phiTheme; autoThemes = { light: "glass-dark", dark: "glass-light" }; applyAppearance(); });
	assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "glass-dark", "Auto uses the configured light theme");
});

test("an open page applies shared settings and local theme edits without reloading", async t => {
	const previous = process.env.PHI_HOME, h = mkdtempSync(join(tmpdir(), "phi-theme-"));
	process.env.PHI_HOME = h;
	t.after(() => { process.env.PHI_HOME = previous; rmSync(h, { recursive: true, force: true }); });
	const dir = join(h, "config", "themes"); mkdirSync(dir, { recursive: true });
	const { page } = await open(t, { width: 1180, height: 820 }, "light");
	await page.evaluate(() => { window.samePage = true; sideConfigAdd({id:"shared",levels:[],parts:["name"]}); });
	writeFileSync(join(h, "config", "settings.json"), '{"theme":{"light":"custom"}}');
	writeFileSync(join(h, "config", "sidebar.json"), '{"layout":"shared"}');
	const theme = join(dir, "custom.ottytheme");
	writeFileSync(theme, '[meta]\nname="Custom"\n[token]\nforeground="#123456"');
	await page.waitForFunction(() => document.documentElement.dataset.theme === "custom" && sideConfigV1().id === "shared");
	assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--text")), "#123456");
	writeFileSync(theme, '[token]\nforeground="#345678"');
	await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--text") === "#345678");
	assert.equal(await page.evaluate(() => window.samePage), true);
});

assert.ok(remoteAppHtml.length > 0);
