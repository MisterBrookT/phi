// @area ui-phone @speed pr
// brook 12-20 (via tools, web-footer): "bring the TUI's one-line footer to the page footer (web, iPad, phone)."
// Rule: one line at every width. Left: cwd (branch), stats, context, notices; right: model thinking. When narrow, pieces go
// in the TUI's order (phi-personal #113): provider, other stats, branch, cwd (… from the left), cwd, context; the notices
// (brook 12-16 moon) stay until only the model is left; the model goes last. CSS ellipsis is only the last resort.
// One browser case per layout: iPhone 402, iPad 820 and 1180, Mac 1920.
import test from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const shots = process.env.PHI_SHOTS;
const footer = { path: "~/workspace/tools/phi-personal (pp-footer-one-line)", metrics: "↑120k ↓3.0k R900k W2.0k CH 88.2% 16.0%/400k", notices: "☾", right: "(phi-google) gemini-4-neon high" };

const fn = n => remoteAppHtml.match(new RegExp(`function ${n}\\([^)]*\\)\\{[^\\n]*(?:\\n(?!function |/\\*|let |addEventListener|document)[^\\n]*)*`))[0];
const escSrc = remoteAppHtml.match(/const esc=[^\n]*/)[0].split(/;(?=const |function )/)[0];
const { piFooterLine, piFooterHtml } = new Function(`${escSrc}${fn("shortPath")};${fn("piFooterLine")};${fn("piFooterHtml")};return {piFooterLine,piFooterHtml}`)();
const text = p => [[p.path, p.stats, p.notices].filter(Boolean).join("  "), p.model].filter(Boolean).join("  ");

test("piFooterLine: everything on one row when wide, provider in parentheses", () => {
	const p = piFooterLine(footer, "/x", 200);
	assert.deepEqual(p, { path: "~/workspace/tools/phi-personal (pp-footer-one-line)", stats: "↑120k ↓3.0k R900k W2.0k CH 88.2% 16.0%/400k", notices: "☾", model: "(phi-google) gemini-4-neon high" });
	const { document } = parseHTML(`<div>${piFooterHtml(footer, "/x", 200)}</div>`);
	assert.equal(document.querySelectorAll(".pf-row").length, 1, "one row");
	assert.equal(document.querySelectorAll("[data-pf-model]").length, 1, "the model button stays");
});

test("piFooterLine: drop order as columns shrink; never wider than cols while the model fits", () => {
	const seen = { provider: 0, stats: 0, branch: 0, cwd: 0, context: 0, notices: 0, model: 0 };
	for (let w = 200; w >= 10; w--) {
		const p = piFooterLine(footer, "/x", w), l = text(p);
		if (w >= 33) assert.ok([...l].length <= w, `${w}: ${l}`);
		for (const [k, re] of Object.entries({ provider: /\(phi-google\)/, stats: /CH/, branch: /pp-footer/, cwd: /phi-personal/, context: /16\.0%/, notices: /☾/, model: /gemini-4-neon high/ })) if (re.test(l)) seen[k] = w;
	}
	assert.ok(seen.provider > seen.stats && seen.stats > seen.branch && seen.branch >= seen.cwd && seen.cwd > seen.context && seen.context > seen.notices && seen.notices > seen.model, JSON.stringify(seen));
	assert.match(text(piFooterLine(footer, "/x", 50)), /^…\S*phi-personal  16\.0%\/400k  ☾  gemini-4-neon high$/);
	assert.equal(text(piFooterLine(footer, "/x", 30)), "☾  gemini-4-neon high");
});

test("piFooterLine: an older Mac without path falls back to the session folder", () => {
	assert.equal(piFooterLine({ right: "m" }, "/Users/b/x", 80).path, "~/x");
});

const layouts = [["iPhone", 402, /☾.*gemini-4-neon high/], /* 820 (brook 12-20: the inspector is an overlay below 1000 px, only the sidebar is a column): the composer is ~590px since 12-27, so the whole folder, context, moon, model */ ["iPad portrait", 820, /^~\/workspace\/tools\/phi-personal 16\.0%\/400k ☾ gemini-4-neon high$/], ["iPad landscape", 1180, /phi-personal.*16\.0%\/400k.*☾.*gemini-4-neon high/], ["Mac", 1920, /pp-footer-one-line.*CH 88\.2%.*☾.*\(phi-google\) gemini-4-neon high/]];
for (const [layout, width, expected] of layouts) test(`page footer is one line (${layout} ${width})`, async t => {
	const hub = await startFakeHub(remoteAppHtml);
	hub.state.details.work.footer = footer;
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", colorScheme: "dark", locale: "en-US" });
	const page = await ctx.newPage();
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.locator("#piFooter .pf-model").waitFor();
	const r = await page.$eval("#piFooter", f => ({ rows: f.querySelectorAll(".pf-row").length, h: f.querySelector(".pf-row").getBoundingClientRect().height, line: parseFloat(getComputedStyle(f).lineHeight), text: f.innerText.replace(/\s+/g, " "), clipped: [...f.querySelectorAll(".pf-row > *")].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className), model: f.querySelector(".pf-model").getBoundingClientRect().right }));
	assert.equal(r.rows, 1, "one row");
	assert.ok(r.h < r.line * 1.6, `one line high: ${r.h} vs line ${r.line}`);
	assert.match(r.text, expected);
	assert.deepEqual(r.clipped, [], "the pieces fit; no ellipsis needed");
	assert.ok(r.model <= width, "model inside the viewport");
	if (shots) await page.locator("#form").screenshot({ path: `${shots}/after-${width}.png` });
});
