// @area tools @speed commit
// @passes-on-base 12-10 CI timing flakes: waits on conditions instead of fixed times; same behaviour checked
// brook 2026-11-22: "do all, you decide" (make the suite less flaky). Rule: a test waits for the real condition (a
// selector, a response, a file, a poll with a deadline), never for a fixed time: no `page.waitForTimeout(n)`, no
// `await new Promise(r => setTimeout(r, n))` / `await sleep(n)` used as a wait. Existing ones are counted; the count
// may only go down (lower BASELINE when you convert some), never up.
// Bug behind it: 224 fixed waits, and browser files that were flaky because of them (5eb3087b).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { allTests } from "../../scripts/test-run.mjs";

// 203 -> 278 (brook 11-27, test audit step 3): the count now sees sleeps behind helpers (settle(page, ms), local sleep
// helpers); same tests, honest number.
const BASELINE = 247; // 266 -> 247: split, web-tab and handoff tests wait on conditions (12-10 CI flakes); 278 -> 270: merged composer, slash and 4u strip files (test audit step 5); 268: flow-files-tab waits for the open state (12-02); 294 -> 266: settle(page) waits for running CSS transitions, so the inspector/split tests drop their settle(page, ms) (12-09)
export const FIXED_WAIT = /\.waitForTimeout\(|await\s+new Promise\(\s*\(?\s*\w+\s*\)?\s*=>\s*setTimeout\(\s*\w+\s*,[^)]*\)\s*\)|await\s+(sleep|delay|wait)\(\s*\d[\d_]*\s*\)/g;
// A sleep on a line with `for (`/`while (` is a poll interval inside a wait-for-condition loop: allowed.
const POLL = /\b(for|while)\s*\(/;
const SLEEP = /\.waitForTimeout\(|new Promise\(\s*\(?\s*\w+\s*\)?\s*=>\s*setTimeout\(/;
// A local helper whose one-line body is a sleep (`const settle = page => page.waitForTimeout(450)`): each call is a fixed wait.
const helpersOf = src => [...src.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\(?[\w\s,]*\)?\s*=>\s*([^\n]*)/g)].filter(m => SLEEP.test(m[2]) && !POLL.test(m[2])).map(m => m[1]);
export const countFixedWaits = src => {
	const lines = src.split("\n").filter(l => !POLL.test(l)), helpers = helpersOf(src);
	// sleep(300)/delay(n)/wait(n) with a number already match FIXED_WAIT: count those names only when called with a variable.
	const named = helpers.filter(h => /^(sleep|delay|wait)$/.test(h)), other = helpers.filter(h => !named.includes(h));
	const calls = helpers.length ? new RegExp([other.length && `await\\s+(?:${other.join("|")})\\(`, named.length && `await\\s+(?:${named.join("|")})\\((?!\\s*\\d)`].filter(Boolean).join("|"), "g") : null;
	// The shared settle(page, ms) sleeps only when given a time.
	const timedSettle = helpers.includes("settle") ? null : /\bsettle\(\s*\w+\s*,\s*\d/g;
	return lines.reduce((n, l) => n + (l.match(FIXED_WAIT) ?? []).length + (calls ? (l.match(calls) ?? []).length : 0) + (timedSettle ? (l.match(timedSettle) ?? []).length : 0), 0);
};
const root = new URL("../..", import.meta.url).pathname;

test("the pattern catches the fixed sleeps and leaves real waits alone", () => {
	assert.equal(countFixedWaits("await page.waitForTimeout(300); await new Promise(r => setTimeout(r, 50)); await sleep(100);"), 3);
	assert.equal(countFixedWaits("await page.waitForSelector('#x'); await waitFor(() => ok()); setTimeout(done, 10);"), 0);
	assert.equal(countFixedWaits("for (let i = 0; i < 99 && !ok(); i++) await new Promise(r => setTimeout(r, 20));"), 0, "a poll interval is fine");
});

// brook 11-27 ("do all", test audit step 3): sleeps hidden in helpers count too: a call to a local helper whose body is
// a fixed sleep (`const settle = page => page.waitForTimeout(450)`) counts once per call, and the shared
// `settle(page, ms)` from tests/helpers/ui-net.mjs counts when given a time; plain `settle(page)` waits for fonts + 2
// animation frames, no sleep.
test("sleeps behind helpers are counted per call", () => {
	assert.equal(countFixedWaits("const settle = page => page.waitForTimeout(450);\nawait settle(page);\nawait settle(page);"), 3);
	assert.equal(countFixedWaits("const nap = () => new Promise((r) => setTimeout(r, 150));\nawait nap();"), 1);
	assert.equal(countFixedWaits("import { settle } from '../../helpers/ui-net.mjs';\nawait settle(page); await settle(page, 300);"), 1);
	const helper = readFileSync(root + "tests/helpers/ui-net.mjs", "utf8").match(/export async function settle[\s\S]*?\n}/)[0];
	assert.match(helper, /if \(ms\)/, "settle sleeps only when given a time");
});

test("fixed waits in tests only go down", () => {
	const per = allTests().filter(f => f !== "tests/core/flow-no-fixed-waits.test.mjs").map(f => [f, countFixedWaits(readFileSync(root + f, "utf8"))]).filter(([, n]) => n);
	const total = per.reduce((s, [, n]) => s + n, 0);
	assert.ok(total <= BASELINE, `${total} fixed waits > baseline ${BASELINE}: wait for the condition instead.\n${per.sort((a, b) => b[1] - a[1]).slice(0, 15).map(([f, n]) => `${n} ${f}`).join("\n")}`);
	if (total < BASELINE) console.log(`fixed waits ${total} < baseline ${BASELINE}: lower BASELINE`);
});
