// @area tools @speed commit
// @passes-on-base 2027-01-02 taken over from phi's add-on, which tested phi's own code; the code did not change
// brook 11-10: "make our whole repo easy to diagnose and fix; each part clear." `npm run doctor` prints one line per
// part (hub, relay, phi db, subagent config, pi-subagents patch, Pi version, data files): OK, or
// what is wrong and where to look. Local only, under 3 s. These cases run it against fake dirs.
import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tempDir } from "../helpers/temp-dir.mjs";
import { join } from "node:path";
import { dataFiles, doctor, env, hub, phidb, piVersion, relay, subagentConfig, subagentConsistency, subagentLines } from "../../scripts/doctor.mjs";

const pin = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).devDependencies["@earendil-works/pi-coding-agent"];
const fake = () => {
	const d = tempDir("phi-doctor-"), home = join(d, "phi"), agent = join(d, "agent");
	mkdirSync(join(home, "proactive"), { recursive: true }); mkdirSync(join(agent, "extensions/subagent"), { recursive: true });
	return env({ PHI_HOME: home, PI_CODING_AGENT_DIR: agent, PHI_REMOTE_PORT: "1" }, { token: "", piVersion: pin, daemon: `{\n\t"PID" = 42;\n};` });
};

test("hub: OK when something answers on the port, else names the port and the log", async () => {
	const c = fake();
	assert.match((await hub(c)).msg, /nothing answers on :1; see .*logs/);
	const s = createServer((_, r) => r.end("hi")); await new Promise(r => s.listen(0, "127.0.0.1", r));
	try { assert.equal((await hub({ ...c, port: s.address().port })).ok, true); } finally { s.close(); }
});

// brook 11-17 "root fix for the relay deploy": the relay check reads the live slot from the router's /slots
// (no ~/.phi/relay-live-version any more; that file belonged to the removed single-Worker deploy).
test("relay: OK names the live slot from /slots; unreadable /slots is a problem", async () => {
	const c = fake();
	assert.match((await relay({ ...c, readLive: async () => "green" })).msg, /OK \(live slot green\)/);
	const r = await relay({ ...c, readLive: async () => undefined });
	assert.equal(r.ok, false); assert.match(r.msg, /could not read the live slot/);
});

test("phi db: missing, ok, not a db (brook 11-20: replaces the health override check)", () => {
	const c = fake(), f = join(c.home, "phi.db");
	assert.equal(phidb(c).msg, "OK (not created yet)");
	const d = new DatabaseSync(f); d.exec("PRAGMA journal_mode=WAL; CREATE TABLE kv(key TEXT PRIMARY KEY, value TEXT, updated INTEGER)"); d.close();
	assert.match(phidb(c).msg, /OK \(0 kv keys\)/);
	rmSync(f, { force: true }); for (const x of ["-wal", "-shm"]) rmSync(f + x, { force: true }); writeFileSync(f, "not sqlite");
	assert.equal(phidb(c).ok, false);
});

test("subagent config: toolActivation must be eager", () => {
	const c = fake(), f = join(c.agent, "extensions/subagent/config.json");
	assert.match(subagentConfig(c).msg, /no .*config.json/);
	writeFileSync(f, JSON.stringify({ toolActivation: "lazy" }));
	assert.match(subagentConfig(c).msg, /toolActivation is "lazy"/);
	writeFileSync(f, JSON.stringify({ toolActivation: "eager" }));
	assert.equal(subagentConfig(c).ok, true);
});

test("Pi version: equal to the package.json pin, else both versions", () => {
	const c = fake();
	assert.equal(piVersion(c).ok, true);
	assert.match(piVersion({ ...c, piVersion: "0.0.1" }).msg, new RegExp(`pi is 0.0.1, package.json pins ${pin.replace(/\./g, "\\.")}`));
});

test("data files: every json/jsonl parses; a broken one is named with its writer", () => {
	const c = fake();
	writeFileSync(join(c.home, "proactive/live.json"), "[]");
	writeFileSync(join(c.home, "proactive/inbox.jsonl"), '{"id":1}\n');
	assert.equal(dataFiles(c).msg, "OK (2 parse)");
	writeFileSync(join(c.home, "proactive/inbox.jsonl"), '{"id":1}\n{bro\n');
	assert.match(dataFiles(c).msg, /inbox.jsonl \(1 bad lines\)/);
});

test("the whole run gives one row per part, under 3 s", async () => {
	const t0 = Date.now(), rows = await doctor(fake());
	assert.deepEqual(rows.map(r => r.part), ["hub", "session tools", "subagent lines", "relay", "phi db", "subagent config", "Pi version", "data files", "phone link"]);
	assert.ok(Date.now() - t0 < 3000);
});

// brook 2026-12-11: "every extra extension like subagents should move to phi-brook". The subagents and background
// plugins live in a package now; without it installed, doctor reports them missing instead of failing.
test("subagent checks: a missing subagents plugin is reported, not a crash", async () => {
	const c = { ...fake(), packages: [] };
	const r = subagentConfig(c);
	assert.equal(r.ok, true); assert.match(r.msg, /skipped \(no subagents plugin installed\)/);
	const l = await subagentLines(c);
	assert.equal(l.ok, true); assert.match(l.msg, /skipped/);
});

test("helpers: a session that shows more or fewer than really run, or does not draw them, is named; equal is OK", () => {
	assert.equal(subagentConsistency("work", ["a", "b"], { rows: 2, shown: true }).ok, true);
	const ghost = subagentConsistency("work", ["a", "b"], { rows: 2, shown: false });
	assert.equal(ghost.ok, false); assert.match(ghost.msg, /work.*2 live.*not drawn/);
	const missing = subagentConsistency("work", ["a", "b"], { rows: 1, shown: true });
	assert.equal(missing.ok, false); assert.match(missing.msg, /work.*2 live.*1 shown/);
	const dead = subagentConsistency("work", [], { rows: 1, shown: true });
	assert.equal(dead.ok, false); assert.match(dead.msg, /0 live.*1 shown/);
	assert.equal(subagentConsistency("work", [], { rows: 0 }).ok, true);
});
