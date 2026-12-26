// @area tools @speed commit
// brook 12-14 (hub skills/code/testing.md rule 8): "one flaky test must not block everyone". A file flaky in the gate goes
// to tests/quarantine.json at once (date, PR, failure line) through a small auto-merge PR, and the gate starts on that PR;
// a listed file leaves after 3 green nightlies in a row (flow-ratchet-props Q1) or with its fix PR.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { addQuarantine, closeQuarantinePrs, entriesFrom, openNightPr, openPr, readQuarantine } from "../../scripts/quarantine.mjs";
import { nightRows } from "../../scripts/nightly-after.mjs";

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

// brook 12-20 (quarantine-prs: "7 open quarantine PRs piled up; fix why they don't merge, then add a cleanup"). The gate's
// PRs sat BLOCKED: the dispatched gate's `test (locked)` passed, but a bot-triggered pull_request suite with no jobs failed
// on the same commit and hid it from the PR; the dispatched gate now also posts its result as a commit status. The gate is
// started before auto-merge is set, a failing `gh pr merge --auto` is logged (not swallowed), and a file that already has
// an open quarantine PR gets no second one.
const gh = (open = []) => { const calls = [], logs = []; return { calls, logs, log: m => logs.push(m), run: (cmd, a) => {
	calls.push([cmd, ...a].join(" "));
	if (cmd === "gh" && a[1] === "list") return JSON.stringify(open);
	if (cmd === "gh" && a[1] === "create") return "https://x/pull/8";
	if (cmd === "gh" && a[1] === "merge") throw new Error("GraphQL: Pull request is in clean status (enablePullRequestAutoMerge)");
	return "";
} }; };
const entry = file => ({ file, at: "2026-12-20", pr: 7, why: "flaky in the gate: boom" });

test("CI: the gate starts before auto-merge; a refused auto-merge is logged with gh's error", () => {
	const d = root(), g = gh();
	assert.equal(openPr([entry("tests/b.test.mjs")], { root: d, workflow: "pr.yml", run: g.run, log: g.log }), "https://x/pull/8");
	const at = c => g.calls.findIndex(x => x.startsWith(c));
	assert.ok(at("gh workflow run") >= 0 && at("gh workflow run") < at("gh pr merge"), g.calls.join("\n"));
	assert.match(g.logs.join("\n"), /auto-merge.*https:\/\/x\/pull\/8.*clean status/);
});

test("CI: a file that already has an open quarantine PR gets no second PR; the others still do", () => {
	const d = root(), open = [{ url: "https://x/pull/5", headRefName: "quarantine/a", title: "tests: quarantine tests/a.test.mjs (flaky in the gate of #3)" }];
	let g = gh(open);
	assert.equal(openPr([entry("tests/a.test.mjs")], { root: d, workflow: "pr.yml", run: g.run, log: g.log }), "");
	assert.ok(!g.calls.some(c => c.startsWith("gh pr create") || c.startsWith("git push")), g.calls.join("\n"));
	g = gh(open);
	openPr([entry("tests/a.test.mjs"), entry("tests/b.test.mjs")], { root: d, workflow: "pr.yml", run: g.run, log: g.log });
	assert.ok(g.calls.some(c => c.startsWith("git checkout -q -B quarantine/b ")), g.calls.join("\n"));
	assert.deepEqual(readQuarantine(d).files.map(f => f.file), ["tests/b.test.mjs"]);
});

// brook 12-20 (quarantine-prs item 4): the nightly closes an open quarantine PR that is conflicted, or whose files are no
// longer flaky: each already listed in tests/quarantine.json (the green-night count there takes over) or green tonight.
test("nightly: a conflicted quarantine PR, or one whose files passed tonight, is closed; one still flaky stays", () => {
	const d = root(), calls = [];
	addQuarantine([{ file: "tests/b.test.mjs", at: "x", why: "w" }], d);
	const open = [
		{ number: 1, url: "u1", headRefName: "quarantine/a", mergeable: "CONFLICTING", mergeStateStatus: "DIRTY", title: "tests: quarantine tests/a.test.mjs (flaky in the gate of #3)" },
		{ number: 2, url: "u2", headRefName: "quarantine/a", mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", title: "tests: quarantine tests/a.test.mjs (flaky in the gate of #4)" },
		{ number: 3, url: "u3", headRefName: "quarantine/b+c", mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", title: "tests: quarantine tests/b.test.mjs, tests/c.test.mjs (flaky in the gate of #5)" },
		{ number: 4, url: "u4", headRefName: "quarantine/c", mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", title: "tests: quarantine tests/c.test.mjs (flaky in the gate of #6)" },
	];
	const closed = closeQuarantinePrs(["tests/a.test.mjs"], { root: d, run: (cmd, a) => { calls.push([cmd, ...a].join(" ")); return a[1] === "list" ? JSON.stringify(open) : ""; } });
	assert.deepEqual(closed.map(c => c.url), ["u1", "u3", "u4"]);
	assert.ok(calls.some(c => c.startsWith("gh pr close u1 ") && c.includes("--delete-branch")));
	assert.ok(!calls.some(c => c.startsWith("gh pr close u2")), "a.test.mjs failed tonight: still flaky");
});

test("pr.yml: a dispatched gate posts its result as a `test (locked)` commit status (the PR shows no dispatched check)", () => {
	const y = readFileSync(join(import.meta.dirname, "../../.github/workflows/pr.yml"), "utf8");
	assert.match(y, /statuses: write/);
	assert.match(y, /github\.event_name == 'workflow_dispatch'\n\s+run: gh api "repos\/\$\{\{ github\.repository \}\}\/statuses\/\$\{\{ github\.sha \}\}" -f context="test \(locked\)"/);
});

// tools 2026-12-26: the night runs on GitHub, so its last job moves the green-night counts and the lower file-size limits.
const listed = () => { const d = root(); addQuarantine([{ file: "tests/a.test.mjs", at: "x", why: "w", green: 2 }], d); return d; };
const nightPr = async (d, o, { open, sizes = false } = {}) => { const g = gh(open); return { url: await openNightPr({ at: "2026-12-27", flaky: [], failed: [], count: true, ...o }, { root: d, run: g.run, log: g.log, lowerSizes: () => sizes }), ...g }; };
const commitOf = g => g.calls.find(c => c.includes(" commit "));

test("after the night: a third green night releases a file, a flaky one goes in, in one PR with the gate started on it", async () => {
	const d = listed(), r = await nightPr(d, { flaky: ["tests/b.test.mjs"] });
	assert.equal(r.url, "https://x/pull/8");
	assert.deepEqual(readQuarantine(d).files.map(f => [f.file, f.at]), [["tests/b.test.mjs", "2026-12-27"]]);
	assert.ok(r.calls.includes("gh workflow run pr.yml --ref quarantine/night"), r.calls.join("\n"));
	assert.match(commitOf(r), /-- tests\/quarantine\.json$/);
});

test("after the night: a red or flaky file starts again at 0; a run by hand counts no green night and opens no PR", async () => {
	for (const o of [{ failed: ["tests/a.test.mjs"] }, { flaky: ["tests/a.test.mjs"] }]) { const d = listed(); await nightPr(d, o); assert.equal(readQuarantine(d).files[0].green, 0); }
	const d = listed(), hand = await nightPr(d, { count: false });
	assert.deepEqual([hand.url, readQuarantine(d).files[0].green, hand.calls.some(c => c.startsWith("git push"))], ["", 2, false]);
});

test("after the night: lower file-size limits go into the same PR; an open PR of an earlier night is replaced", async () => {
	const d = root(), r = await nightPr(d, {}, { sizes: true, open: [{ url: "u5", headRefName: "quarantine/night", title: "tests: after the night of 2026-12-26" }] });
	assert.match(commitOf(r), /-- tests\/file-size-baseline\.json$/);
	assert.ok(r.calls.some(c => c.startsWith("gh pr close u5")), r.calls.join("\n"));
});

test("nightly.json -> rows: known flaky files count as failed; a suite that did not end counts for nothing", () => {
	const r = { at: "2026-12-27T19:43:00Z", files: 382, flaky: ["c"], breaks: ["a"], known: [{ file: "b", at: "x" }] };
	assert.deepEqual(nightRows(r, true), { at: "2026-12-27", flaky: ["c"], failed: ["a", "b"], count: true });
	assert.equal(nightRows({ ...r, files: 0 }, true).count, false);
	assert.equal(nightRows(r, false).count, false);
});

test("nightly.yml: only the last job may write; it runs on main after a red suite too, and only the schedule counts", () => {
	const y = parse(readFileSync(join(import.meta.dirname, "../../.github/workflows/nightly.yml"), "utf8")), a = y.jobs.after;
	assert.deepEqual([y.permissions, y.jobs.suite.permissions, a.permissions], [{ contents: "read" }, undefined, { contents: "write", "pull-requests": "write", actions: "write" }]);
	assert.equal(a.if, "always() && github.ref == 'refs/heads/main'");
	assert.match(a.steps.at(-1).run, /nightly-after\.mjs .*github\.event_name == 'schedule' && '--count'/);
});
