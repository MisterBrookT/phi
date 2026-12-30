// @area health @speed commit
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-13: "can we add measurement for agents? including you. so that later it is more easy to diagnose".
// The question to answer from the log: why did this job take 75 minutes?
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const events = mkdtempSync(join(tmpdir(), "agents-"));
process.env.STATE_EVENTS = events;
const { emit, read, pathOf } = await import("../../state/index.ts");
const { commandLabel, isTest, report, reportLines, find, todayLines, prune, KEEP_DAYS } = await import("../../state/agents.ts");
const { run, when } = await import("../../scripts/agents.mjs");

// 4u 11-13: the label comes from the command that does the work, not the prefix; never an argument.
test("a command's label is the work it does: prefixes, env, timeout and ssh are looked through", () => {
	for (const [cmd, label] of [
		["cd /tmp/x && npm run check", "npm run check"],
		["cd ~/w && FOO=1 BAR=2 timeout 600 node --test tests/a.test.mjs", "node --test"],
		["env -i PATH=$PATH HOME=$HOME node scripts/ratchet.mjs --raise", "node ratchet.mjs"],
		["timeout -s KILL 90 npm test", "npm test"],
		["ssh dgx 'cd mlkit && make doctor'", "ssh dgx make"],
		["ssh -p 2222 -o StrictHostKeyChecking=no brook@a800 nvidia-smi", "ssh a800 nvidia-smi"],
		["git commit -qm 'fix: the token sk-ant-secret'", "git commit"],
		["export X=1; sleep 5; git status --short", "git status"],
		["cd /tmp && ls -la | head", "ls"],
		["python3 - <<'PY'\nimport os\nprint(os.environ['TOKEN'])\nPY", "python3"],
		["(time nohup python3 -m pytest -q tests) 2>&1 | tail", "python3 -m pytest"],
		["git log | head; cd x && npm run ratchet", "npm run ratchet"],
		["curl -H 'Authorization: Bearer abc123' https://x.test/y?token=zzz", "curl"],
		["cd /tmp", ""], [undefined, ""],
	]) assert.equal(commandLabel(cmd), label, String(cmd));
	assert.doesNotMatch(commandLabel("FOO=secret /Users/brook/bin/tool --key=abc /private/path"), /secret|abc|private|Users/);
	for (const t of ["npm run check", "node --test", "npm test", "ssh dgx make", "python3 -m pytest", "npm run ratchet", "swift test"]) assert.ok(isTest(t), t);
	for (const t of ["git commit", "ls", "node build.mjs", "ssh dgx nvidia-smi", "npm run deploy"]) assert.ok(!isTest(t), t);
});

const fake = () => {
	const h = {}, bus = {};
	const pi = { on: (n, f) => { (h[n] ??= []).push(f); }, getSessionName: () => "phi-ui", events: { emit: (n, d) => (bus[n] ?? []).forEach(f => f(d)), on: (n, f) => { (bus[n] ??= []).push(f); } } };
	return { pi, h, bus };
};


// The fixture: a 75-minute job. 10:00 start; a 40 min test run; a reload mid-turn; 20 min waiting on a helper.
const T0 = Date.parse("2026-11-13T10:00:00") / 1000, at = min => T0 + min * 60;
const put = (id, min, event, fields = {}) => emit("session", id, event, { ts: at(min), fields });
function job(id = "job-75") {
	put(id, 0, "started", { name: "phi-ui" }); put(id, 0, "busy");
	put(id, 2, "turn", { model: "fable", account: "a", ms: 120_000 });
	put(id, 42, "tool", { tool: "bash", label: "npm run check", ms: 40 * 60_000, ok: false });
	put(id, 43, "tool", { tool: "bash", label: "git commit", ms: 30_000, ok: true });
	put(id, 44, "tool", { tool: "read", ms: 1_000, ok: true });
	put(id, 45, "reload", { midTurn: true }); put(id, 45, "ended"); put(id, 45, "started", { name: "phi-ui", reason: "reload" }); put(id, 45, "busy");
	put(id, 50, "turn", { model: "opus", account: "b", ms: 300_000, stop: "error" });
	put(id, 55, "idle", { open: ["subagent"] });
	put(id, 75, "busy"); put(id, 76, "turn", { model: "opus", account: "b", ms: 60_000 }); put(id, 77, "idle");
	return id;
}

test("the report says where 75 minutes went: tests, other tools, model, waiting, interruptions, slowest calls", () => {
	const id = job(), r = report(id, read("session", id), at(0), at(120));
	assert.equal(Math.round(r.active / 60), 57); assert.equal(Math.round(r.waiting / 60), 20);
	assert.equal(Math.round(r.tests / 60), 40); assert.equal(Math.round(r.tools), 31); assert.equal(Math.round(r.model / 60), 8);
	assert.deepEqual(r.waitedOn, ["subagent"]);
	assert.deepEqual(r.interruptions, { reloads: 1, midTurn: 1, crashes: 0, errors: 1, modelSwitches: 1, accountSwitches: 1 });
	assert.deepEqual(r.slowest.map(c => c.what), ["bash npm run check (failed)", "model opus", "model fable", "model opus", "bash git commit"]);
	const text = reportLines(r).join("\n");
	assert.match(text, /^phi-ui +10:00 to 12:00: 57 min working, 20 min waiting, 43 min idle/);
	assert.match(text, /tests +40 min +52%/); assert.match(text, /waiting +20 min +26%  on subagent/);
	assert.match(text, /interruptions: 1 reload \(1 mid-turn\), 1 model error, 1 model switch, 1 account switch/);
	assert.match(text, /40 min  10:42  bash npm run check \(failed\)/);
	// A time range cuts the sums: only the last half hour.
	const late = report(id, read("session", id), at(60), at(90));
	assert.equal(Math.round(late.waiting / 60), 15); assert.equal(late.tests, 0); assert.equal(late.interruptions.reloads, 0); assert.equal(late.turns, 1);
});

test("a start with no end before it is a crash; an old line without the new fields still counts", () => {
	const id = "crashy";
	put(id, 0, "started", { name: "c" }); put(id, 0, "busy"); put(id, 5, "started", { name: "c" }); put(id, 6, "busy"); put(id, 7, "turn", { model: "m" }); put(id, 8, "idle");
	const r = report(id, read("session", id), at(0), at(10));
	assert.equal(r.interruptions.crashes, 1); assert.equal(r.turns, 1); assert.equal(r.model, 0); assert.equal(Math.round(r.active / 60), 7);
	// A turn still open at the end of the log counts as working, but not for ever (the process may have died).
	put("stuck", 0, "started", {}); put("stuck", 0, "busy");
	assert.equal(report("stuck", read("session", "stuck"), at(0), at(30)).active, 1800);
	assert.equal(report("stuck", read("session", "stuck"), at(0), at(60 * 24)).active, 7200);
});

test("the command finds an agent by name, id or helper run, and takes a time range", () => {
	put("helper-9", 10, "started", { parent: "job-75", run: "abcd1234-0000-0000-0000-000000000000", child: 0 }); put("helper-9", 10, "busy"); put("helper-9", 30, "idle");
	assert.deepEqual(find("abcd1234"), ["helper-9"]); assert.ok(find("phi-ui").includes("job-75")); assert.deepEqual(find("job-7"), ["job-75"]);
	const now = at(130) * 1000;
	assert.match(run(["abcd1234", "--since", "10:00"], { now })[0], /helper of job-75.*20 min working/);
	assert.match(run(["job-75", "--since", "11:00", "--until", "11:30"], { now })[0], /11:00 to 11:30: 2 min working, 15 min waiting/);
	assert.deepEqual(run(["nobody"], { now }), ['no agent named "nobody" in the log']);
	assert.throws(() => run(["x", "--since", "soon"], { now }), /cannot read the time/);
	assert.equal(when("2h", now), now / 1000 - 7200);
});

test("doctor's block: one line per agent that worked today, biggest share and interruptions; old files are not opened", () => {
	writeFileSync(pathOf("session", "old-one"), "not json\n"); utimesSync(pathOf("session", "old-one"), at(-60 * 24 * 40), at(-60 * 24 * 40));
	const lines = todayLines(at(0), at(120));
	assert.match(lines.find(l => /phi-ui/.test(l)), /phi-ui +57 min working   most: tests 52%   1 reload \(1 mid-turn\), 1 model error/);
	assert.ok(lines.some(l => /helper helper-9 +20 min working   most: other 100%   no interruptions/.test(l)), lines.join("\n"));
	assert.match(run([], { now: at(120) * 1000 })[0], /^agents since 00:00/);
});

// 2026-12-30: the add-on that signs in to the models writes the turns, in a folder of its own.
test("the add-on's turns stand in for phi's own, each once; with no turn at all the model's time is unknown, not 0", () => {
	const now = at(120) * 1000, turn = (min, ms) => ({ ts: at(min), event: "turn", model: "opus", account: "b", ms });
	const turns = id => id === "job-75" ? [turn(2, 120_000), turn(50, 300_000), turn(76, 60_000), turn(77, 60_000)] : [];
	const line = (id, o) => run([id, "--since", "10:00"], { now, ...o }).find(l => /^  model/.test(l));
	assert.match(line("job-75", {}), /8 min .* 3 answers/, "no add-on: phi's own rows");
	assert.match(line("job-75", { turns }), /9 min .* 4 answers/);
	assert.match(line("helper-9", { turns }), /model +unknown/);
	assert.match(run([], { now, turns }).find(l => /phi-ui/.test(l)), /57 min working/);
});

// brook 11-13 (via 4u): "Session event log cap: 30 days, turn it on". Only the session folder; the hub runs it once a day.
test("session event files not written for 30 days are deleted, newer ones and other folders stay; the hub service runs it", async () => {
	assert.equal(KEEP_DAYS, 30);
	emit("run", "old-run", "started", { ts: at(0) }); utimesSync(pathOf("run", "old-run"), at(-60 * 24 * 40), at(-60 * 24 * 40));
	// day-29 is 29 days old both on the fixture clock and on the real clock the hub service prunes with (it used to age out
	// once the real date passed the fixture day).
	const day29 = Math.max(at(-60 * 24 * 29), Date.now() / 1000 - 29 * 86_400);
	writeFileSync(pathOf("session", "day-29"), ""); utimesSync(pathOf("session", "day-29"), day29, day29);
	assert.deepEqual(prune(0, at(120) * 1000), [], "0 days = keep everything");
	assert.deepEqual(prune(undefined, at(120) * 1000), ["old-one"]);
	for (const [k, id] of [["session", "job-75"], ["session", "day-29"], ["run", "old-run"]]) assert.ok(existsSync(pathOf(k, id)), id);
	const { startEventCap } = await import("../../plugins/remote/hub/hub-service.ts");
	writeFileSync(pathOf("session", "old-two"), ""); utimesSync(pathOf("session", "old-two"), 1, 1);
	const log = [], stop = startEventCap(l => log.push(l), { firstMs: 1 }); await new Promise(r => setTimeout(r, 50)); stop();
	assert.ok(!existsSync(pathOf("session", "old-two"))); assert.match(log.join("\n"), /session events: 1 file older than 30 days removed/);
	assert.doesNotThrow(() => { const s = startEventCap(() => { throw new Error("log broke"); }, { firstMs: 1 }); s(); });
});
