// @area health @speed commit
import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emit, pathOf, read, sessionState, sessions, subjects } from "../../state/index.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "state-"));

test("envelope matches mlkit events.py plus id and host; one line per event", () => {
	const r = tmp();
	const e = emit("session", "abc", "model", { root: r, ts: 100, fields: { model: "claude-opus-4-6", provider: "phi-anthropic" } });
	const line = JSON.parse(readFileSync(pathOf("session", "abc", r), "utf8").trim());
	assert.deepEqual(Object.keys(line).slice(-9).sort(), ["event", "host", "id", "kind", "part", "source", "subject", "ts", "v"].sort());
	assert.equal(line.v, 1); assert.equal(line.part, null); assert.equal(line.model, "claude-opus-4-6"); assert.equal(e.id, line.id);
	assert.throws(() => emit("session", "abc", "bogus", { root: r }), /unknown event/);
	assert.throws(() => emit("session", "../x", "idle", { root: r }), /one path component/);
	assert.throws(() => emit("nope", "x", "idle", { root: r }), /unknown event/);
	emit("session", "x", "idle", { root: r, fields: { v: 9, kind: "run", ts: -1 } });
	const [x] = read("session", "x", r);
	assert.equal(x.v, 1); assert.equal(x.kind, "session"); assert.notEqual(x.ts, -1, "fields cannot override the envelope");
});

test("readers skip torn tails, other versions and bad ts; mlkit-written lines (no id/host) still read", () => {
	const r = tmp();
	emit("run", "x112", "started", { root: r, ts: 1 });
	appendFileSync(pathOf("run", "x112", r), '{"v":2,"ts":2}\n{"v":1,"ts":"no"}\n{"v":1,"ts":3,"kind":"run","subject":"x112","part":null,"event":"done","source":"launcher"}\n{"v":1,"ts":4,"ki');
	assert.deepEqual(read("run", "x112", r).map(e => e.ts), [1, 3]);
	assert.deepEqual(subjects("run", r), ["x112"]);
});

test("session state: model and status fold; unknown stays null; silent sessions go stale; none = untracked", () => {
	const r = tmp();
	assert.equal(sessionState([]).status, "untracked");
	emit("session", "s1", "started", { root: r, ts: 1000, fields: { name: "phi", cwd: "/w" } });
	assert.deepEqual(sessionState(read("session", "s1", r), 1001), { status: "idle", model: null, provider: null, name: "phi", cwd: "/w", started: 1000, lastTs: 1000 });
	emit("session", "s1", "model", { root: r, ts: 1010, fields: { model: "gpt-5.5", provider: "phi-codex" } });
	emit("session", "s1", "busy", { root: r, ts: 1020 });
	const s = sessions(r, 1030).s1;
	assert.equal(s.status, "busy"); assert.equal(s.model, "gpt-5.5");
	assert.equal(sessions(r, 1020 + 901).s1.status, "stale");
	emit("session", "s1", "ended", { root: r, ts: 1040 });
	assert.equal(sessions(r, 99999).s1.status, "ended", "ended never goes stale");
});

test("default root matches mlkit: ~/.phi/state/events on the Mac, ~/.cache/mlkit/events elsewhere; STATE_EVENTS overrides", async () => {
	const { root } = await import("../../state/index.ts");
	const old = process.env.STATE_EVENTS; delete process.env.STATE_EVENTS;
	try { assert.match(root(), process.platform === "darwin" ? /\/\.phi\/state\/events$/ : /\/\.cache\/mlkit\/events$/); }
	finally { if (old !== undefined) process.env.STATE_EVENTS = old; }
	process.env.STATE_EVENTS = "/x"; assert.equal(root(), "/x"); delete process.env.STATE_EVENTS; if (old !== undefined) process.env.STATE_EVENTS = old;
});

test("runs: folded per part; any open part keeps the run active; retrofit-only running part is untracked; stalled needs a fresh mirror", async () => {
	const { runs } = await import("../../state/index.ts");
	const { writeFileSync } = await import("node:fs");
	const r = tmp(), ev = (part, event, ts, f = {}, source = "launcher") => emit("run", "x112", event, { root: r, ts, part, source, fields: f });
	// The real x112 shape (11-06): two blocks done, v2 FP8 started but only reconstructed, a spend-only part.
	ev("v4 FP8", "started", 1000, { host: "dgx" }, "retrofit"); ev("v4 FP8", "done", 1100, { done: 38815, total: 38815 }, "retrofit");
	ev("v2 bf16", "started", 1000, { host: "a800c" }, "retrofit"); ev("v2 bf16", "done", 1200, { done: 77630 }, "retrofit");
	ev("v2 FP8", "started", 1000, { host: "a800" }, "retrofit"); ev("v2 FP8", "gpu", 1001, { gpu: 0 }, "retrofit");
	ev(null, "spend", 1300, { usd: 4 }, "retrofit");
	writeFileSync(join(r, "run", ".mirrored"), "1990\n");
	let x = runs(r, 2000).x112;
	assert.equal(x.status, "active", "v2 FP8 is not done: the run is not done");
	assert.equal(x.parts["v2 FP8"].status, "untracked", "only reconstructed events: no heartbeats will come, so not stalled");
	assert.equal(x.parts["v4 FP8"].done, 38815); assert.equal(x.parts[""], undefined, "spend-only part has no status");
	// A live part: progress, then silence with a fresh mirror = stalled; with an old mirror = stale.
	ev("live", "started", 1900, { total: 10 }); ev("live", "progress", 1950, { done: 3, total: 10 });
	assert.equal(runs(r, 2000).x112.parts.live.status, "running");
	writeFileSync(join(r, "run", ".mirrored"), "2690\n");
	assert.equal(runs(r, 2700).x112.parts.live.status, "stalled");
	writeFileSync(join(r, "run", ".mirrored"), "1950\n");
	assert.equal(runs(r, 2700).x112.parts.live.status, "stale");
	ev("v2 FP8", "done", 2701, { done: 77630 }, "launcher"); ev("live", "done", 2702, { done: 10 });
	assert.equal(runs(r, 2710).x112.status, "done", "all parts done");
	ev("live", "failed", 2703); assert.equal(runs(r, 2710).x112.status, "failed");
	assert.equal(runs(tmp(), 1).x112, undefined);
});
