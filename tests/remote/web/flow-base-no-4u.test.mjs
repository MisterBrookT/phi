// @area ui-phone @speed commit
// brook 2026-12-10 (repo split, PR 1 of 4): "the phone page base (plugins/remote/web) no longer names 4u. One small hook
// list in the base page, next to the existing inspSection/web.ts piece mechanism, not a second mechanism. 4u registers its
// hooks, markup and CSS from plugins/foryou/web. Move exp-timeline into foryou. Done = zero uses of those names in
// plugins/remote (grep), with a test asserting that."
// Rule: no file under plugins/remote names a 4u page global; the base page builds and boots its hooks without foryou.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const NAMES = /\b(forYou|renderForYou|openForYou|renderLive|fyPre|fyOpen|fyStatus|jobCards?|jobWaitLine|linesOpen|answerCard|fyFeedHtml|fyLogHtml|openFeedLog|feed|fyChat|fyBadge|fyLoaded|forYouPage)\b/;
const code = s => s.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
const files = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? files(p) : [p]; });

test("no file under plugins/remote names a 4u page global (grep)", () => {
	const hits = files(root + "plugins/remote").flatMap(p => readFileSync(p, "utf8").split("\n").map((l, i) => [p.slice(root.length) + ":" + (i + 1), l.match(NAMES)?.[0]]).filter(x => x[1]));
	assert.deepEqual(hits.map(x => x.join(" ")), []);
});

test("the base page has no timeline and keeps its hook list; it boots alone", async () => {
	assert.equal(existsSync(root + "plugins/remote/web/features/exp-timeline"), false);
	assert.match(readFileSync(root + "plugins/remote/web/core/js/01-core-api.ts", "utf8"), /const hooks=/);
	const { buildPage, remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
	const features = JSON.parse(readFileSync(root + "plugins/remote/web/features.json", "utf8"));
	assert.doesNotMatch(buildPage(features), NAMES, "the base page names none of them");
	assert.match(remoteAppHtml, /<\/style><\/head><body>/, "the base closes its own style block (a plugin piece used to)");
});

// brook 2026-12-10 (repo split PR 1b): "4u CSS in base ... Move it into plugins/foryou/web (a css piece). 4u colours in
// 00-theme.ts (palette-*-foryou): 4u defines them."
test("no base CSS piece styles a 4u class or defines a 4u colour", () => {
	const dir = root + "plugins/remote/web/core/css";
	const hits = readdirSync(dir).flatMap(n => readFileSync(join(dir, n), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
		.match(/\.(foryou|fy|fy-[\w-]+|mc-foryou|job-[\w-]+)\b|palette-(msg-foryou|src-[\w-]+|hue-\d|grad-[\w-]+)/g)?.map(m => n + " " + m) || []);
	assert.deepEqual(hits, []);
});
test("the phone page base names 4u only in comments (grep /foryou|fy-|4u/i)", () => {
	const hits = files(root + "plugins/remote/web").filter(p => /\.(ts|md)$/.test(p) && !p.endsWith("icon.ts")) // features.json keeps the on/off switch per plugin feature
		.flatMap(p => code(readFileSync(p, "utf8")).split("\n").map((l, i) => [p.slice(root.length) + ":" + (i + 1), l.match(/.{0,30}(foryou|\bfy-|\b4u\b).{0,30}/i)?.[0]]).filter(x => x[1]));
	assert.deepEqual(hits.map(x => x.join(" ")), []);
});
