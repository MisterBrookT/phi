// @area tools @speed commit
// brook 12-14 (hub skills/code/testing.md rule 8): "one flaky test must not block everyone". A file flaky in the gate goes
// to tests/quarantine.json at once (date, PR, failure line) through a small auto-merge PR, and the gate starts on that PR;
// a listed file leaves after 3 green nightlies in a row (flow-ratchet-props Q1) or with its fix PR.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addQuarantine, entriesFrom, openPr, readQuarantine } from "../../scripts/quarantine.mjs";

const root = () => { const d = mkdtempSync(join(tmpdir(), "q-")); mkdirSync(join(d, "tests")); for (const f of ["a", "b"]) writeFileSync(join(d, `tests/${f}.test.mjs`), ""); return d; };

test("the gate's flaky rows become entries with date, PR and failure line; each file once", () => {
	const e = entriesFrom(['{"file":"tests/a.test.mjs","why":"AssertionError: 1 !== 2"}', '{"file":"tests/a.test.mjs","why":"x"}', "junk"], { pr: "12", at: "2026-12-14" });
	assert.deepEqual(e, [{ file: "tests/a.test.mjs", at: "2026-12-14", pr: 12, why: "flaky in the gate: AssertionError: 1 !== 2" }]);
});

test("adding keeps listed files once and skips files that are gone", () => {
	const d = root();
	assert.deepEqual(addQuarantine([{ file: "tests/a.test.mjs", at: "x", why: "w" }, { file: "tests/gone.test.mjs", at: "x", why: "w" }], d), ["tests/a.test.mjs"]);
	assert.deepEqual(addQuarantine([{ file: "tests/a.test.mjs", at: "y", why: "w" }], d), []);
	assert.deepEqual(readQuarantine(d).files.map(f => f.file), ["tests/a.test.mjs"]);
});

test("CI: one branch off main with the entry, an auto-merge PR, and the gate dispatched on it", () => {
	const d = root(), calls = [];
	const url = openPr([{ file: "tests/b.test.mjs", at: "2026-12-14", pr: 7, why: "flaky in the gate: boom" }], { root: d, workflow: "pr.yml",
		run: (cmd, a) => { calls.push([cmd, ...a].join(" ")); return cmd === "gh" && a[1] === "create" ? "https://x/pull/8" : ""; } });
	assert.equal(url, "https://x/pull/8");
	assert.ok(calls.some(c => c.startsWith("git checkout -q -B quarantine/b origin/main")));
	assert.ok(calls.some(c => c.startsWith("git push") && c.includes("refs/heads/quarantine/b")));
	assert.ok(calls.includes("gh pr merge https://x/pull/8 --auto --squash"));
	assert.ok(calls.includes("gh workflow run pr.yml --ref quarantine/b"), "a PR opened with the job token starts no run of its own");
	assert.ok(!calls.some(c => /push .*:refs\/heads\/main\b/.test(c)), "never pushes main");
	assert.match(readFileSync(join(d, "tests/quarantine.json"), "utf8"), /"pr": 7/);
});
