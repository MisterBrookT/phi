// @area ui-phone @speed commit
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

const root = new URL("../../../plugins/", import.meta.url).pathname;
const sources = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? sources(join(dir, e.name))
	: /\.(ts|html)$/.test(e.name) && !/vendor/.test(e.name) ? [join(dir, e.name)] : []);
const FACE = /[\u{1F600}-\u{1F64F}\u{1F910}-\u{1F92F}\u{1F970}-\u{1F97F}\u{1F9D0}\u{263A}\u{2639}]/u;
const BELL = /[\u{1F514}\u{1F515}\u{1F6CE}]/u;
const isRed = hex => { const h = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join("") : hex.slice(1, 7); const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); return r >= 180 && g < 110 && b < 110; };

/** Emoji faces, red badges and bells in one source text: UI strings and CSS. */
export function calmViolations(text, name = "page") {
	const bad = [];
	for (const m of text.matchAll(new RegExp(FACE, "gu"))) bad.push(`${name}: emoji face ${m[0]}`);
	for (const m of text.matchAll(new RegExp(BELL, "gu"))) bad.push(`${name}: bell ${m[0]}`);
	for (const [, sel, body] of text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}<>]+)\{([^{}]*)\}/g)) {
		const s = sel.trim().split(/[;\n]/).at(-1).trim();
		if (/bell/i.test(s)) bad.push(`${name}: bell style ${s}`);
		const bg = /background(?:-color)?:\s*(#[0-9a-f]{3,6}\b|red\b)/i.exec(body)?.[1];
		if (/badge|unread|count|notif/i.test(s) && bg && (bg === "red" || isRed(bg))) bad.push(`${name}: red badge ${s}`);
	}
	return bad;
}

// Rule (brook 11-09, from docs/design.md "Feel"): calm paper, not a dashboard: no emoji faces, no red badges, no bells.
test("no emoji faces, red badges or bells in the phone page or plugin UI strings and CSS", () => {
	const bad = [...calmViolations(remoteAppHtml), ...sources(root).flatMap(f => calmViolations(readFileSync(f, "utf8"), f.slice(root.length)))];
	assert.deepEqual(bad, []);
});

test("the calm scan catches a face, a bell and a red count badge", () => {
	assert.deepEqual(calmViolations(`<style>.fy-count{background:#ff3b30;color:#fff}.fy-bell{width:20px}.x{background:#e00}</style>'Done 😀' + '🔔'`), [
		"page: emoji face 😀", "page: bell 🔔", "page: red badge .fy-count", "page: bell style .fy-bell"]);
});
