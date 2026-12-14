// @area tools @speed commit
// @passes-on-base whole-set guard: main raises no baseline today; raising any number in a baseline file makes it fail.
// brook 2026-12-10 (invariants report #11/#15): every baseline only shrinks, but each check read the baseline from the
// same tree it checked, so a hand edit that raised a number (file-size, types, eslint suppressions, knip, fixed waits)
// passed. Here every number is compared with the merge base (origin/main, or PHI_BASE on CI): none may go up, and no
// file or rule may be added to a baseline.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mergeBase } from "../../scripts/test-run.mjs";

const root = new URL("../../", import.meta.url).pathname;
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
const atBase = (base, f) => { try { return execFileSync("git", ["show", `${base}:${f}`], { cwd: root, encoding: "utf8", env: gitEnv, stdio: ["ignore", "pipe", "ignore"] }); } catch { return undefined; } };
const now = f => readFileSync(root + f, "utf8");

/** Every numeric leaf as path -> number; arrays count as their length. */
export function numbers(v, path = "", out = {}) {
	if (typeof v === "number") out[path] = v;
	else if (Array.isArray(v)) out[path + "#length"] = v.length;
	else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (k !== "//") numbers(x, path ? `${path}/${k}` : k, out);
	return out;
}
/** Paths whose number rose, or that are new, from before to after. */
export const grew = (before, after) => Object.entries(after).filter(([k, n]) => !(k in before) || n > before[k]).map(([k, n]) => `${k}: ${before[k] ?? "new"} -> ${n}`);

const JSON_BASELINES = ["tests/file-size-baseline.json", "tests/types-baseline.json", "eslint-suppressions.json", "tests/knip-baseline.json"];
const fixedWaits = src => ({ BASELINE: Number(src.match(/const BASELINE = (\d+)/)?.[1]) });

test("grew: a raised or added number is caught, a lowered or dropped one is not", () => {
	assert.deepEqual(grew(numbers({ a: 1, b: { c: 2 } }), numbers({ a: 1, b: { c: 3 } })), ["b/c: 2 -> 3"]);
	assert.deepEqual(grew(numbers({ a: 2 }), numbers({ a: 1, n: 5 })), ["n: new -> 5"]);
	assert.deepEqual(grew(numbers({ a: 2, gone: 4, l: [1, 2] }), numbers({ a: 1, l: [1] })), []);
});

test("no baseline number is higher than on the merge base", () => {
	let base; try { base = mergeBase(); } catch { return; } // no origin/main (a fresh clone without it): nothing to compare
	const bad = [];
	for (const f of JSON_BASELINES) { const b = atBase(base, f); if (b !== undefined) bad.push(...grew(numbers(JSON.parse(b)), numbers(JSON.parse(now(f)))).map(x => `${f} ${x}`)); }
	const w = "tests/core/flow-no-fixed-waits.test.mjs", wb = atBase(base, w);
	if (wb) bad.push(...grew(fixedWaits(wb), fixedWaits(now(w))).map(x => `${w} ${x}`));
	assert.deepEqual(bad, [], "a baseline only shrinks: fix the new finding instead of raising the number");
});
