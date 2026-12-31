// @area ui-phone @speed pr
// @passes-on-base 12-26 phone sheet: only the list of variables the page sets itself at run time grew (--sheet-keyboard, --sheet-part)
// @passes-on-base the Worker's theme list was already right (2026-12-26); the new case keeps it so
// @passes-on-base over-tests 2026-12-25: drops the theme list, colour and px cases; the Settings case gains Auto/system checks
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
// Rule (over-tests 2026-12-25): which themes ship and their colours and sizes are design, not rules; kept: every theme defines
// every variable the page reads, no literal look outside the loader, picking a theme changes the page, Auto follows the system
// and the configured targets, and an open page takes a theme change without reloading.
// @passes-on-base only adds the preload test-run already gives; a bare node --test now matches CI
// brook 2026-12-14 (a local run matches CI): load the hermetic env here too, so a bare `node --test` never sees this Mac's ~/.phi.
import '../../helpers/hermetic.mjs';
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { defaultsTable, themeVars } from "../../../plugins/remote/web/core/css/00-theme.ts";
import { allCss as cssPieces, allJs as jsPieces } from "../../../plugins/remote/web/build.ts";
import { parseTheme, themeFiles } from "../../../plugins/remote/web/themes/index.ts";
import { autoThemes } from "../../../plugins/remote/web/themes/theme-hub.ts";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

const fixture = parseTheme(readFileSync(new URL("../../fixtures/themes/plain-paper.ottytheme", import.meta.url), "utf8"));
const declared = css => new Set([...css.matchAll(/(--[a-z0-9-]+):/g)].map(m => m[1]));
const rootOf = file => cssPieces.find(p => p[1] === file)[2].match(/:root\{[^}]*\}/)[0], roles = rootOf("core/css/00-theme.ts") + rootOf("core/css/04-blocks.ts") + rootOf("core/css/11-layout-wide.ts"); // the chat's blocks and the top line: sizes, the same in every theme
// brook 2026-12-10 (repo split PR 1b): a plugin defines its own colours in a :root block of its CSS piece (4u: palette-src-*, hues).
const pluginRoots = cssPieces.filter(p => !p[1].startsWith("core/")).map(p => p[2].match(/^:root\{[^}]*\}/)?.[0] || "").join("");
// var(--x) in the CSS, and var(--x-'+i+') built in scripts (job hues, gradients): every index the loader must define.
const pageVars = [...new Set([...cssPieces, ...jsPieces].flatMap(p => [...p[2].matchAll(/var\((--[a-z0-9-]+)/g)].map(m => m[1])))].filter(v => !v.endsWith("-"))
	.concat(jsPieces.some(p => p[2].includes("--palette-hue-")) ? [0, 1, 2, 3, 4, 5, 6, 7].map(i => `--palette-hue-${i}`).concat([0, 1, 2, 3, 4, 5, 6].flatMap(i => [`--palette-grad-${i}-a`, `--palette-grad-${i}-b`])) : []);
// Variables the page sets itself at run time (layout widths, keyboard, per-item hue), not theme values.
const runtime = new Set(["--size", "--h", "--text-x", "--keyboard-offset", "--sheet-keyboard", "--sheet-part", "--side-w", "--files-w", "--insp-w", "--term-w", "--canvas-w", "--web-w", "--set-card", "--set-ctl", "--set-sep", "--you", "--doing", "--acct-x", "--depth", "--ln", "--pv-bar",
	"--total-scale-factor", "--text-scale-factor", "--min-font-size", "--font-height", "--scale-x", "--rotate"]); // the second line: sizes of a PDF's text, set by pdf.js and 33b-pdf.ts while it draws;  // --depth: a nested sidebar row (core/js/07-side-model.ts); --ln: digits of a code file's last line number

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
test("Settings > Appearance: picking a theme changes the page and sticks; Auto follows the system scheme and the Mac's targets", async t => {
	const { page, base, tk } = await open(t, { width: 1180, height: 820 }, "light");
	assert.deepEqual(await (await fetch(`${base}/api/theme`, { headers: { authorization: `Bearer ${tk}` } })).json(), autoThemes(), "the hub serves Auto's pair");
	await page.evaluate(() => showAppearance());
	const sheet = page.getByRole("dialog", { name: "Settings" });
	await sheet.locator('[data-set-nav="look"]').click();
	// 12-13 shared Settings restyle: the theme is Otty's select pill.
	const pick = sheet.getByRole("combobox", { name: "Theme" });
	assert.equal(await pick.inputValue(), "auto");
	assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), autoThemes().light, "Auto follows the light system scheme");
	await page.emulateMedia({ colorScheme: "dark" });
	await page.waitForFunction(t => document.documentElement.dataset.theme === t, autoThemes().dark, { timeout: 5000 });
	await page.emulateMedia({ colorScheme: "light" });
	await page.waitForFunction(t => document.documentElement.dataset.theme === t, autoThemes().light, { timeout: 5000 });
	const before = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--text"));
	await pick.selectOption("glass-dark");
	assert.deepEqual(await page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.documentElement).colorScheme]), ["glass-dark", "dark"]);
	assert.notEqual(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--text")), before, "the page repaints");
	await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.theme === "glass-dark");
	await page.evaluate(() => { delete localStorage.phiTheme; autoThemes = { light: "glass-dark", dark: "glass-light" }; applyAppearance(); });
	assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "glass-dark", "Auto uses the configured light theme");
});

test("an open page applies shared settings and local theme edits without reloading", async t => {
	const previous = process.env.PHI_HOME, h = mkdtempSync(join(tmpdir(), "phi-theme-"));
	process.env.PHI_HOME = h;
	t.after(() => { if (previous === undefined) delete process.env.PHI_HOME; else process.env.PHI_HOME = previous; rmSync(h, { recursive: true, force: true }); });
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

// docs/themes.md: the relay Worker has no file system, so files.worker.ts names every theme; a missing one is not on the phone.
test("the relay Worker's theme list is the .ottytheme files in the folder, each under its own name", () => {
	const dir = new URL("../../../plugins/remote/web/themes/", import.meta.url), src = readFileSync(new URL("files.worker.ts", dir), "utf8");
	const file = Object.fromEntries([...src.matchAll(/^import (\w+) from "\.\/([\w-]+)\.ottytheme";$/gm)].map(m => [m[1], m[2]]));
	const listed = [...src.slice(src.indexOf("themeTexts")).matchAll(/"([\w-]+)": (\w+)/g)];
	for (const [, slug, name] of listed) assert.equal(file[name], slug, `${slug} is its own file`);
	assert.deepEqual(listed.map(m => m[1]).sort(), readdirSync(dir).filter(f => f.endsWith(".ottytheme")).map(f => f.slice(0, -10)).sort());
});

// brook 2026-12-28: "after my mouse hangs on the spinner it becomes weird". Safari and Phi.app (WebKit) take a missing start or end of a
// motion from where the thing is at that moment, again at each change of an inherited style (the colour under the mouse). The sign of a
// running step slid out of its box that way and stayed gone.
test("every @keyframes says where it starts and where it ends", () => {
	const bad = [];
	for (const [, file, css] of cssPieces) for (const [, name, body] of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)) {
		const at = [...body.matchAll(/([^{}]+)\{/g)].flatMap(m => m[1].split(",").map(s => s.trim().replace(/^from$/, "0%").replace(/^to$/, "100%")));
		if (!at.includes("0%") || !at.includes("100%")) bad.push(`${file}: ${name}`);
	}
	assert.deepEqual(bad, []);
});
