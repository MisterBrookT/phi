// @area tools @speed commit
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 2026-12-06: "when a PR touches plugins/remote/web/ (or other page inputs: reuse RELAY_INPUTS ...), also run the
// browser tests of the affected areas (the phone-page tests: screen-state, flow-ui-net-pixels, the remote/web, todo and
// subagents flow-* browser tests). Install Playwright chromium in CI with caching. Keep the required check name
// 'test (locked)'." Pixel goldens stay Mac-only (nightly tier, Mac fonts); webkit files stay off the Linux runner.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pageSelection, parseArgs } from "../../scripts/test-run.mjs";
import { RELAY_INPUTS } from "../../plugins/remote/transports/cloudflare/index.ts";

const root = new URL("../..", import.meta.url).pathname, page = p => RELAY_INPUTS.test(p);

test("a page change selects the phone-page browser tests; any other change selects none", () => {
	const files = pageSelection(["plugins/remote/web/remote-web.ts"], page);
	for (const f of ["tests/remote/web/flow-workspace.test.mjs"])
		assert.ok(files.includes(f), f);
	assert.ok(!files.includes("tests/remote/web/flow-ui-net-pixels.test.mjs"), "pixel goldens are Mac fonts: nightly tier on the Mac only");
	assert.ok(!files.includes("tests/remote/web/flow-ipad-tabs.test.mjs"), "webkit files stay off the Linux runner");
	// tools 2026-12-25: flow-term-middle was red since #263, unseen in CI: a comment with the word webkit left it out.
	for (const f of ["flow-term-middle", "flow-keyboard"]) assert.ok(files.includes(`tests/remote/web/${f}.test.mjs`), `${f} only mentions webkit, it starts chromium`);
	assert.deepEqual(pageSelection(["plugins/some-plugin/index.ts"], page), []);
	assert.ok(pageSelection(["plugins/some-plugin/web.ts"], page).length, "a plugin web.ts is a page input");
	assert.equal(parseArgs(["--page", "--ci"]).page, true);
});

// tools 2026-12-25 (#265): a PR that changed only a browser test was green with 0 browser tests run. Rule: a changed
// chromium test of the pr tier runs itself, with or without a page input; webkit files and other tests do not join.
test("a changed browser test runs itself", () => {
	const own = "tests/remote/web/flow-term-middle.test.mjs", outside = "tests/remote/hub/flow-send-status.test.mjs";
	assert.deepEqual(pageSelection([own, "tests/remote/web/flow-ipad-tabs.test.mjs", "tests/scripts/test-select.test.mjs"], page), [own]);
	assert.ok(pageSelection([outside, "plugins/remote/web/remote-web.ts"], page).includes(outside), "one outside the page areas too");
});

test("the required check 'test (locked)' runs the page tests with a cached chromium", () => {
	const y = readFileSync(join(root, ".github/workflows/pr.yml"), "utf8") + readFileSync(join(root, ".github/actions/setup/action.yml"), "utf8");
	assert.match(y, /name: test \(locked\)/);
	assert.match(y, /actions\/cache\/restore@v4[\s\S]*ms-playwright/);
	assert.match(y, /playwright install( --with-deps)? chromium/);
	assert.match(y, /test-run\.mjs --page --ci/);
});

// brook 2026-12-16 ("a normal PR's required CI check finishes under 3 min"): page PRs took 4.1-4.5 min (runs 49614866721,
// 49494186809, 49480295950): the page shards waited for the checks job (~70 s), then ran 2 shards of 125-187 s. They now
// start at once, select their own files, and split 3 ways.
test("page shards start in parallel with the checks job, 3 of them", () => {
	const y = readFileSync(join(root, ".github/workflows/pr.yml"), "utf8");
	const page = y.slice(y.indexOf("\n  page:"), y.indexOf("\n  package:"));
	assert.doesNotMatch(page, /needs:/);
	assert.match(page, /shard: \[1\/3, 2\/3, 3\/3\]/);
});

// brook 2026-12-09: "these broke unseen because they run only in the nightly. Propose and implement the simple fix: e.g. a
// PR that touches a file runs the nightly tests mapped to it too (by @area)." Rule: a PR touching a page input runs every
// chromium pr-tier test of the page areas (@area ui-phone, relay/pins), wherever the file lives (remote/hub, remote/session,
// transports too, not only remote/web); and a file that only names a browser helper in a string is no browser file, so the
// hook and the CI pr run still run it (flow-no-fixed-waits was skipped everywhere but the nightly).
test("a page change runs the browser tests of the page areas, by @area not by path", () => {
	const files = pageSelection(["plugins/remote/web/core/js/31-submit.ts"], page);
	for (const f of ["tests/remote/hub/flow-sidebar-v2.test.mjs", "tests/remote/hub/flow-no-sideways.test.mjs", "tests/remote/hub/flow-editor.test.mjs", "tests/remote/transports/cloudflare/flow-blue-green-switch.test.mjs"])
		assert.ok(files.includes(f), f);
});

test("naming a browser helper in a string does not make a browser file", async () => {
	const { usesBrowser } = await import("../../scripts/test-run.mjs");
	assert.equal(usesBrowser("tests/core/flow-no-fixed-waits.test.mjs"), false);
});

// tools 2026-12-21 (main green): a run of main itself (workflow_dispatch) skipped the page shards, so a page test red on
// main was seen only as "red on the base too" inside a pull request. Rule: a dispatched run runs every page file with no
// base to excuse a failure; a pull request still selects by its change and compares with its base.
test("a dispatched run runs every page file, with no base; a pull request is unchanged", () => {
	const every = pageSelection([], page, { all: true }), byChange = pageSelection(["plugins/remote/web/remote-web.ts"], page);
	assert.ok(byChange.length && byChange.every(f => every.includes(f)));
	assert.equal(parseArgs(["--page", "--ci", "--all"]).all, true);
	const y = readFileSync(join(root, ".github/workflows/pr.yml"), "utf8"), job = y.slice(y.indexOf("\n  page:"), y.indexOf("\n  package:"));
	assert.doesNotMatch(job, /\n    if: github\.event_name == 'pull_request'/);
	assert.match(job, /--page --ci --shard \$\{\{ matrix\.shard \}\} \$\{\{ github\.event_name == 'pull_request' && format\('--base \{0\}', github\.event\.pull_request\.base\.sha\) \|\| '--all' \}\}/);
	assert.match(job, /--page --ci \$\{\{ github\.event_name != 'pull_request' && '--all' \|\| '' \}\} --list/);
});

// tools 2026-12-21 (main green): a dispatched run had two browser paths. The `slow` input ran the pr tier with browser
// files in the pr jobs, which install no browser: 124 files failed on a missing executable, none of them a real failure.
// Rule: one path. The page shards (the only jobs with chromium) run every chromium file of the pr tier on a dispatched
// run, whatever its area; webkit files stay on the Mac nightly; the pr jobs never run a browser file.
test("one browser path on a dispatched run: the page shards run every chromium file of the pr tier", async () => {
	const { filesFor, startsWebkit, usesBrowser } = await import("../../scripts/test-run.mjs");
	const every = new Set(pageSelection([], page, { all: true }));
	const left = filesFor({ tier: "pr", ci: true, withQuarantined: true }).filter(f => usesBrowser(f) && !every.has(f));
	assert.ok(every.has("tests/remote/hub/flow-send-status.test.mjs"), "a chromium file outside the page areas");
	assert.deepEqual(left.filter(f => !startsWebkit(f) && f !== "tests/scripts/flow-test-tags.test.mjs"), [], "chromium files no dispatched job runs");
	const y = readFileSync(join(root, ".github/workflows/pr.yml"), "utf8");
	assert.doesNotMatch(y, /inputs\.slow|^      slow:/m);
	for (const line of y.split("\n").filter(l => /test-run\.mjs --tier pr/.test(l))) assert.match(line, /--no-browser/);
});
