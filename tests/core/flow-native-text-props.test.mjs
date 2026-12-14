// @area ui-mac @speed commit
// @passes-on-base property over behaviour already fixed (62fb373b, b1fc56ed); it guards the class, not a new rule
// brook 2026-12-09 (refactor phase 4): "every bug ever fixed becomes a property test". Bug class: rows that do not read
// like native Pi (62fb373b: '·' separators and 'click/x to expand' hints leaked from upstream rows). Property: whatever
// mix of separators, hints and ANSI an upstream row carries, nativeLine leaves no '·'/'•' and no foreign expand hint.
import assert from "node:assert/strict";
import test from "node:test";
import { check, fc } from "../helpers/props.mjs";
import { nativeLine } from "../../plugins/core/native-text.ts";

const piece = fc.constantFrom("a", "rows", " ", "·", "•", "…", "...", "3 rows hidden", "2 earlier lines", "click to expand", "x to expand", "tap to collapse", "(", ")", ",", "\x1b[2m", "\x1b[0m");
const row = fc.array(piece, { maxLength: 14 }).map(p => p.join(""));
const plain = s => s.replace(/\x1b\[[0-9;]*m/g, "");

test("nativeLine: no dot separator and no foreign expand hint survive", () => {
	check(fc.property(row, s => {
		const out = plain(nativeLine(s));
		assert.doesNotMatch(out, /[\u00b7\u2022]/, JSON.stringify(s));
		assert.doesNotMatch(out, /\b(click|x|tap|enter) to (expand|collapse)/, JSON.stringify(s));
	}), 1000);
});

test("nativeLine: a row with nothing to rewrite is returned as is", () => {
	check(fc.property(fc.string({ unit: fc.constantFrom("a", "b", " ", "1", "-", "\x1b[1m") }), s => { assert.equal(nativeLine(s), s); }));
});
