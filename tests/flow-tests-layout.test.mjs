// @area tools @speed commit
// brook 2026-11-20 (approved rule, docs/code_quality.md): "tests mirror the code. plugins/<p>/<module>.ts ->
// tests/<p>/<module>.test.mjs; cross-module -> tests/<p>/flow-<name>.test.mjs; shared data in tests/fixtures/; no dates
// or feature names in test file names." Like Kairos's doctor `tests_layout`.
// Every test file sits at a mirrored path whose source exists, or is a flow-* file in a folder that mirrors code.
// Files not there yet are listed in tests/tests-layout.json with a reason; the list only shrinks (like tests/ratchet.json).
// Bug behind it: tests named by date and feature could not be found from the code (b30becc6).
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, basename, join } from "node:path";
import { allTests } from "../scripts/test-run.mjs";

const root = join(import.meta.dirname, "..");
const LIST = "tests/tests-layout.json";
const cfg = JSON.parse(readFileSync(join(root, LIST), "utf8"));
const SRC = ["ts", "mjs", "js"];
/** Code roots a test folder may mirror: tests/<p>/ -> plugins/<p>/, tests/scripts|relay|state/ -> that folder. */
const codeDir = d => [join("plugins", d), d].find(c => d && existsSync(join(root, c)));

/** -> undefined when `file` (tests/...) is at a mirrored path, else why not. */
export function layoutProblem(file, has = p => existsSync(join(root, p))) {
	if (!file.startsWith("tests/") || file.startsWith("tests/helpers/") || file.startsWith("tests/fixtures/")) return undefined;
	const rel = file.slice(6), d = dirname(rel), name = basename(rel).replace(/\.test\.(mjs|ts|js)$/, "");
	if (/(^|-)(\d{4}-)?(0[1-9]|1[0-2])-?[0-3]\d($|-)/.test(name)) return "a date in the name"; // 1120, 11-20, 2026-11-20 (401, 403 are HTTP codes)
	if (d === ".") return name.startsWith("flow-") ? undefined : "not in a mirrored folder (tests/<plugin>/<module>.test.mjs)";
	const dirs = [join("plugins", d), d].filter(has);
	if (!dirs.length) return `no code folder plugins/${d}/ or ${d}/`;
	if (name.startsWith("flow-")) return undefined;
	return dirs.some(c => SRC.some(e => has(join(c, `${name}.${e}`)))) ? undefined : `no source ${dirs[0]}/${name}.ts`;
}

test("the mirror rule: module tests need their source, flow tests a code folder, no dates", () => {
	const has = p => ["plugins/core", "plugins/core/knobs.ts", "scripts", "scripts/doctor.mjs", "plugins/remote/hub", "plugins/remote/hub/remote-hub.ts"].includes(p);
	assert.equal(layoutProblem("tests/core/knobs.test.mjs", has), undefined);
	assert.equal(layoutProblem("tests/core/flow-anything.test.mjs", has), undefined);
	assert.equal(layoutProblem("tests/remote/hub/remote-hub.test.mjs", has), undefined);
	assert.equal(layoutProblem("tests/scripts/doctor.test.mjs", has), undefined);
	assert.equal(layoutProblem("tests/flow-repo.test.mjs", has), undefined, "whole-repo rules are flow tests at the top");
	assert.match(layoutProblem("tests/core/nope.test.mjs", has), /no source plugins\/core\/nope\.ts/);
	assert.match(layoutProblem("tests/zzz/flow-x.test.mjs", has), /no code folder/);
	assert.match(layoutProblem("tests/core/flow-x-1120.test.mjs", has), /date/);
	assert.match(layoutProblem("tests/core/flow-x-2026-11-20.test.mjs", has), /date/);
	assert.equal(layoutProblem("tests/core/flow-org-403.test.mjs", has), undefined, "an HTTP code is not a date");
	assert.match(layoutProblem("tests/knobs.test.mjs", has), /not in a mirrored folder/);
	assert.equal(layoutProblem("tests/helpers/x.mjs", has), undefined);
});

test("every test file is at a mirrored path or listed with a reason", () => {
	const files = allTests().filter(f => f.startsWith("tests/"));
	const bad = files.filter(f => layoutProblem(f) && !cfg.exceptions[f.slice(6)]).map(f => `${f}: ${layoutProblem(f)}`);
	assert.deepEqual(bad, [], "move the file to tests/<plugin>/<module>.test.mjs (or flow-<name>), see docs/code_quality.md");
	for (const [f, why] of Object.entries(cfg.exceptions)) {
		assert.ok(typeof why === "string" && why.trim(), `${LIST}: ${f} needs a reason`);
		assert.ok(files.includes(`tests/${f}`), `${LIST}: ${f} is gone, drop it from the list`);
		assert.ok(layoutProblem(`tests/${f}`), `${LIST}: ${f} is already at a mirrored path, drop it from the list`);
	}
});

test("the exceptions list only shrinks (against git HEAD and main)", () => {
	for (const ref of ["HEAD", "main", "origin/main"]) {
		let old; try { old = JSON.parse(execFileSync("git", ["show", `${ref}:${LIST}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch { continue; }
		const added = Object.keys(cfg.exceptions).filter(f => !(f in old.exceptions));
		assert.deepEqual(added, [], `${LIST} grew against ${ref}: put new tests at a mirrored path instead`);
	}
});
