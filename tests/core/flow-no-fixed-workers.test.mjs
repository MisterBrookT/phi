// @area tools @speed commit
// @passes-on-base a guard: the base has no fixed worker count either; it stops one from coming back
// brook 2026-12-06 ("one shared rule for how many parallel workers a test/build run starts on the Mac"): local parallel
// runs take their count from `jobs`, never a fixed number. This check fails on a bare `-n <number>`, `-n auto` or
// `-j<number>` in the repo's test scripts, hooks and config (`nice -n` is a priority, not a worker count). Other repos copy
// `fixedWorkerFlags` + the file list.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");
export const fixedWorkerFlags = text => text.split("\n").flatMap((l, i) =>
	/(?<!nice )(?<![\w-])-n\s+(\d+|auto)\b|(?<![\w-])-j\s*\d+\b|--jobs[= ]\d+\b|--workers[= ]\d+\b/.test(l) ? [`${i + 1}: ${l.trim()}`] : []);
const files = () => [
	"package.json",
	...["scripts/git-hooks", ".github/workflows"].flatMap(d => existsSync(join(root, d)) ? readdirSync(join(root, d)).map(f => `${d}/${f}`) : []),
	...readdirSync(join(root, "scripts")).filter(f => /^test-|^nightly|^release|^deploy/.test(f)).map(f => `scripts/${f}`),
];

test("the check catches fixed worker counts and lets nice -n and jobs through", () => {
	assert.equal(fixedWorkerFlags("pytest -n 2 tests").length, 1);
	assert.equal(fixedWorkerFlags("pytest -n auto").length, 1);
	assert.equal(fixedWorkerFlags("make -j8").length, 1);
	assert.equal(fixedWorkerFlags("x --workers=4").length, 1);
	assert.deepEqual(fixedWorkerFlags("nice -n 15 node scripts/test-run.mjs --check"), []);
	assert.deepEqual(fixedWorkerFlags("jobs run kairos-pytest -- pytest -n {n}"), []);
});

test("no fixed worker count in test scripts, hooks or config", () => {
	const bad = files().flatMap(f => fixedWorkerFlags(readFileSync(join(root, f), "utf8")).map(h => `${f}:${h}`));
	assert.deepEqual(bad, [], "use `jobs <key>` (hub bin/jobs) for the worker count");
});
