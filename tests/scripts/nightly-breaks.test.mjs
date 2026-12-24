// @area tools @speed commit
// tools 2026-12-25 (nightly owners): "Only new breaks make the night red. A quarantined file that fails every rerun alone
// counts as a new break. Bisect only the files being handed out that night (at most 2)."
import test from "node:test";
import assert from "node:assert/strict";
import { lastPass, pickHandout, sortRed } from "../../scripts/nightly-breaks.mjs";
import { packageNight, runNightly } from "../../scripts/nightly.mjs";

const f = n => `tests/${n}.test.mjs`, red = n => ({ file: f(n), name: "x", status: "fail", error: "boom" });

test("sortRed: a quarantined file is known flaky only when it passes a rerun alone", async () => {
	const r = await sortRed([f("new"), f("flaky"), f("hidden")], [{ file: f("flaky"), at: "2026-12-17" }, { file: f("hidden"), at: "2026-12-18" }], file => file === f("hidden"));
	assert.deepEqual(r, { breaks: [f("new"), f("hidden")], known: [{ file: f("flaky"), at: "2026-12-17" }] });
});

test("pickHandout: at most 2, new breaks first, then the oldest flaky file; none twice while still open", () => {
	const a = { repo: "phi", file: f("a") }, b = { repo: "personal", file: f("b") }, old = { repo: "phi", file: f("old"), at: "2026-12-01" }, young = { repo: "phi", file: f("young"), at: "2026-12-20" };
	const one = pickHandout({ breaks: [a], known: [young, old], quarantined: [young, old] });
	assert.deepEqual(one.handout.map(h => [h.file, h.kind]), [[f("a"), "break"], [f("old"), "flaky"]]);
	const two = pickHandout({ breaks: [a, b], known: [], quarantined: [young, old], handed: one.handed });
	assert.deepEqual(two.handout.map(h => [h.repo, h.file]), [["personal", f("b")]], "a and old are with their owners");
	const three = pickHandout({ breaks: [{ repo: "phi", file: f("old") }], known: [], quarantined: [young, old], handed: two.handed });
	assert.deepEqual(three.handout.map(h => [h.file, h.kind]), [[f("old"), "break"]], "flaky before, now it fails every time");
	assert.deepEqual(pickHandout({ breaks: [a], known: [], quarantined: [], handed: three.handed }).handout.length, 1, "a passed a night, then broke again");
});

test("lastPass: last night's head, or for a file red last night what was recorded then", () => {
	const last = { head: "h2", lastGreen: "h0", fails: [`${f("b")}\0x`, `${f("c")}\0x`], lastPass: { [f("b")]: "h1" } };
	assert.deepEqual(lastPass([f("a"), f("b"), f("c")], last), { [f("a")]: "h2", [f("b")]: "h1", [f("c")]: "h0" });
	assert.deepEqual(lastPass([f("a")], undefined), {});
});

const night = (kv, o) => runNightly({ ratchet: async () => 1, results: () => o.red.map(red), problems: () => o.problems ?? o.red.map(n => `failed: ${f(n)}: x`), head: () => o.head, commits: () => [],
	quarantined: () => o.quarantined ?? [], failsAlone: () => false, culprit: async (file, from, to) => { o.asked?.push([file, from, to]); return { sha: `bad-${file}`, title: "t" }; },
	packages: async () => o.packages ?? [], kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, structuredClone(v)), log: () => {} });

test("runNightly: three breaks: two handed out, each bisected alone from where it last passed; the third the next night", async () => {
	const kv = new Map([["nightly", { head: "h1", lastGreen: "h1", fails: [], ok: true }]]), asked = [];
	assert.equal(await night(kv, { red: ["a", "b", "c"], head: "h2", asked }), 1);
	assert.deepEqual(asked, [[f("a"), "h1", "h2"], [f("b"), "h1", "h2"]]);
	const n = kv.get("nightly");
	assert.deepEqual(n.failures.map(x => x.culprit), [`bad-${f("a")}`, `bad-${f("b")}`, undefined]);
	assert.deepEqual(n.handout.map(h => [h.repo, h.file, h.kind, h.culprit.sha]), [["phi", f("a"), "break", `bad-${f("a")}`], ["phi", f("b"), "break", `bad-${f("b")}`]]);
	asked.length = 0;
	await night(kv, { red: ["a", "b", "c"], head: "h3", asked });
	assert.deepEqual(asked, [[f("c"), "h1", "h3"]]);
});

test("runNightly: only known flaky files red: a green night, one handed out, no bisect; another ratchet problem stays red", async () => {
	const kv = new Map(), asked = [], q = [{ file: f("a"), at: "2026-12-17" }];
	assert.equal(await night(kv, { red: ["a"], head: "h1", quarantined: q, asked }), 0);
	const n = kv.get("nightly");
	assert.deepEqual([n.ok, n.lastGreen, n.known, n.handout, asked], [true, "h1", q, [{ repo: "phi", file: f("a"), at: "2026-12-17", kind: "flaky" }], []]);
	assert.equal(await night(kv, { red: ["a"], head: "h2", quarantined: q, problems: ["failed: x", "coverage 60% is under the floor"] }), 1);
});

test("a package's run: known flaky files do not make the night red, a new break is handed out with its repo", async () => {
	const out = `[test] FAIL: 300 files; failed: ${f("p")}, ${f("q")}; flaky (passed alone): ${f("r")}\n`, quarantined = [{ file: f("q"), at: "2026-12-17", why: "w" }, { file: f("r"), at: "2026-12-18" }];
	const p = await packageNight(out, quarantined, () => false);
	assert.deepEqual([p.breaks, p.known.map(k => k.file)], [[f("p")], [f("q"), f("r")]]);
	const kv = new Map(), green = { ratchet: async () => 0, results: () => [], problems: () => [], head: () => "h", commits: () => [], kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: () => {} };
	assert.equal(await runNightly({ ...green, packages: async () => [{ name: "personal", sha: "abc", code: 1, ...p }] }), 1);
	assert.deepEqual(kv.get("nightly").handout.map(h => [h.repo, h.file, h.kind]), [["personal", f("p"), "break"], ["personal", f("q"), "flaky"]]);
	assert.doesNotMatch(kv.get("nightly").text, /q\.test/, "only the new break is named");
	assert.equal(await runNightly({ ...green, packages: async () => [{ name: "personal", code: 1, ...p, failed: [f("q")], breaks: [] }] }), 0);
});
