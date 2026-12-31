// @area tools @speed commit
// @passes-on-base 2027-01-01: an existing check of phi's own code, taken over from the add-on's tests; the code did not change
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-14 (AI-slop rescan): "match native pi exactly". Every row Phi draws on the Mac and the phone has no "·"
// separator and no "click to ..." hint; every collapsed thing says Pi's "... (N more lines, ctrl+o to expand)". Upstream
// pi-subagents rows (tool results, messages, widgets, the open subagent view) pass through core/native-text.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nativeLine, nativeComponent } from "../../plugins/core/native-text.ts";

const SLOP = /·|click to|x to expand|rows hidden|lines hidden/;

test("upstream wording becomes Pi's own", () => {
	const cases = {
		"  … 25 earlier lines · x to expand": "  ... (25 earlier lines, ctrl+o to expand)",
		"worker · running · 3s": "worker  running  3s",
		"title (click to expand)": "title (ctrl+o to expand)",
		"… 4 rows hidden · ctrl+o to expand": "... (4 more rows, ctrl+o to expand)",
		"Async runs 1/2 · ↓ 0 tokens": "Async runs 1/2  ↓ 0 tokens",
	};
	for (const [from, to] of Object.entries(cases)) assert.equal(nativeLine(from), to);
	assert.equal(nativeLine("\x1b[1mworker\x1b[22m \x1b[2m·\x1b[22m running").replace(/\x1b\[[0-9;]*m/g, ""), "worker  running", "styled rows too");
});

test("snapshot scan: rendered upstream rows carry no '·' or 'click to'", () => {
	const rows = ["a · b", "x (click to expand)", "… 3 lines hidden · x to expand", "\x1b[2m·\x1b[22m done"];
	const c = nativeComponent({ render: () => rows });
	for (const l of c.render(80)) assert.doesNotMatch(l, SLOP, l);
});


// 4u 11-14 (crash): "Rendered line 41 exceeds terminal width (145 > 144)" after the hint was added. A rewritten row
// is cut to the render width.
test("a row exactly at width stays within width after the hint is rewritten", async () => {
	const { visibleWidth } = await import("@earendil-works/pi-tui");
	const w = 60, row = "[subagent] workflow child task-2 completed (click to expand)".padEnd(w, "x").slice(0, w);
	const out = nativeComponent({ render: () => [row] }).render(w);
	for (const l of out) assert.ok(visibleWidth(l) <= w, `${visibleWidth(l)} > ${w}`);
});

// brook 11-17: "press the expand key? no dude ... ctrl+o to expand, same with pi official". No [fresh] chip either.
test("upstream's expand hint and context chip read like Pi", () => {
  assert.equal(nativeLine("  Press the expand key for full output").trim(), "(ctrl+o to expand)");
  assert.equal(nativeLine("  \x1b[36mPress ctrl+o for full output\x1b[39m").replace(/\x1b\[[0-9;]*m/g, "").trim(), "(ctrl+o to expand)");
  assert.equal(nativeLine("[fresh] Async: worker [b19b]"), "Async: worker [b19b]");
});

test("snapshot scan: phi's own drawn strings (terminal and phone) carry no '·' or 'click to'", () => {
	for (const f of ["plugins/remote/web/core/js/09-chat.ts", "plugins/remote/web/core/js/09c-chat-lines.ts", "plugins/core/subagent-line.ts"]) {
		const code = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
		const strings = [...code.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map(m => m[2]);
		assert.ok(strings.length > 0, f);
		for (const s of strings) assert.doesNotMatch(s, /·|click to|Ctrl\+O to/, `${f}: ${s}`);
	}
});
