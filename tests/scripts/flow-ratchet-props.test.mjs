// @area tools @speed commit
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base invariants of the existing ratchet rules (ee1570a3, 6f73496a, ec7c0f8e); no new behaviour
// brook 2026-12-09 (refactor phase 5): invariants of the nightly ratchet, checked over generated configs and runs:
//  R1 a floor only goes up: raise never lowers a number, and any lowered floor without a new dated reset is refused;
//  R2 known failures only shrink; R3 a raised config passes its own check against the same run (no self-red);
//  Q1 quarantine (brook 12-14): a file leaves after exactly GREEN_NIGHTS green nights in a row; any bad night resets it.
import assert from "node:assert/strict";
import test from "node:test";
import { check, fc } from "../helpers/props.mjs";
import { lowered, raised } from "../../scripts/ratchet.mjs";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GREEN_NIGHTS, nightTally, readQuarantine } from "../../scripts/quarantine.mjs";

const pct = fc.integer({ min: 0, max: 1000 }).map(n => n / 10);
const names = ["a", "b", "c"];
const cfg = fc.record({ coverage: pct, tests: fc.nat(500), areas: fc.dictionary(fc.constantFrom("core", "relay"), pct.map(c => ({ paths: ["plugins/x"], coverage: c }))),
	known_failures: fc.subarray(names).map(a => a.map(test => ({ test, reason: "r" }))), skips: fc.constant([]), resets: fc.constant([]) });
const measured = fc.record({ coverage: pct, tests: fc.nat(500), areas: fc.record({ core: fc.record({ pct }), relay: fc.record({ pct }) }) });
const runTests = fc.array(fc.record({ name: fc.constantFrom(...names), file: fc.constant("f"), status: fc.constantFrom("pass", "fail", "skip") }), { maxLength: 6 });

test("R1 R2 R3: raise never lowers, and lowered() accepts a raise", () => {
	check(fc.property(cfg, measured, runTests, (c, m, t) => {
		const n = raised(c, m, t);
		assert.ok(n.coverage >= c.coverage && n.tests >= c.tests);
		for (const [k, a] of Object.entries(c.areas)) assert.ok(n.areas[k].coverage >= a.coverage);
		assert.ok(n.known_failures.every(e => c.known_failures.some(b => b.test === e.test)), "known failures only shrink");
		assert.deepEqual(lowered(c, n), []);
	}));
});

test("R1: a lowered floor or an added known failure is refused unless a new dated reset says why", () => {
	check(fc.property(cfg, fc.constantFrom("coverage", "tests", "area", "known"), fc.boolean(), (c, what, reset) => {
		const n = structuredClone(c);
		if (what === "coverage") { fc.pre(c.coverage > 0); n.coverage = c.coverage - 0.1; }
		if (what === "tests") { fc.pre(c.tests > 0); n.tests = c.tests - 1; }
		if (what === "area") { const k = Object.keys(c.areas)[0]; fc.pre(k && c.areas[k].coverage > 0); n.areas[k].coverage -= 0.1; }
		if (what === "known") { fc.pre(c.known_failures.length < names.length); n.known_failures.push({ test: names.find(x => !c.known_failures.some(e => e.test === x)), reason: "r" }); }
		if (reset) n.resets = [{ date: "2026-12-09", who: "brook", why: "moved code" }];
		assert.equal(lowered(c, n).length > 0, !reset);
	}));
});

test("Q1: a quarantined file leaves after GREEN_NIGHTS green nights in a row; a bad night resets the count", () => {
	check(fc.property(fc.array(fc.boolean(), { maxLength: 8 }), nights => {
		const root = mkdtempSync(join(tmpdir(), "q1-")), file = "tests/a.test.mjs";
		mkdirSync(join(root, "tests")); writeFileSync(join(root, file), "");
		writeFileSync(join(root, "tests/quarantine.json"), JSON.stringify({ files: [{ file, at: "2026-12-14", why: "w" }] }));
		let out = -1;
		nights.forEach((bad, n) => { if (out < 0 && nightTally(bad ? [file] : [], root).released.includes(file)) out = n; });
		const want = (() => { let r = 0; for (let n = 0; n < nights.length; n++) { r = nights[n] ? 0 : r + 1; if (r >= GREEN_NIGHTS) return n; } return -1; })();
		assert.equal(out, want);
		assert.equal(readQuarantine(root).files.length, want < 0 ? 1 : 0);
	}), 100);
});
