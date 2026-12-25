// @area tools @speed commit
// @passes-on-base only its cleanup changed (2026-12-26): an unset PHI_HOME is deleted again, not set to the text undefined
// brook 2026-12-10: "pi exiting due to uncaughtException: Error: database is locked at logAdd <- recordUsage <-
// core/stale.ts quiet() <- a setTimeout. Fix with one design: a background timer in a plugin must never crash pi. The
// one timer helper catches and logs errors (one health row, rate-limited); concurrent writers with a held write
// transaction don't crash."
// Cause found: crashes.json (12-08, five sessions within six minutes) ran release 2954ce18, whose phidb waited 5 s
// (30 s came 12-09); path_probe and usage still opened their own connection to phi.db (5 s and their own setup). Now
// every phi.db table goes through the one phidb connection, and a timer's error becomes a health row, never a crash.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

process.env.PHI_HOME = mkdtempSync(join(tmpdir(), "timer-crash-"));
const H = process.env.PHI_HOME;
const { quiet, quietly, quietAsync } = await import("../../plugins/core/stale.ts");
const { singleInterval, stopSingle } = await import("../../plugins/core/single-timer.ts");
const db = await import("../../plugins/core/phidb.ts");
const until = async (ok, what) => { for (let i = 0; i < 200; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 10)); } assert.fail(what); };
const timerRows = () => db.logRead("health").map(r => r.data).filter(d => d.timerError);

test("a timer whose callback throws does not crash Pi; the error is one health row, rate-limited", async t => {
	db.logClear("health");
	const crashes = []; const onCrash = e => crashes.push(e);
	process.on("uncaughtException", onCrash); t.after(() => process.off("uncaughtException", onCrash));
	let ticks = 0;
	const h = singleInterval("throwing-test", () => { ticks++; throw new Error("database is locked"); }, 5);
	setTimeout(quietly(() => { throw new Error("database is locked"); }), 1);
	await until(() => ticks >= 3, "the interval keeps ticking");
	stopSingle("throwing-test", h);
	assert.deepEqual(crashes.map(String), []);
	assert.equal(timerRows().length, 1, "one row per message per 10 min");
	assert.match(timerRows()[0].timerError, /database is locked/);
});

test("quiet() drops a stale error silently, returns values, and turns a rejection into undefined", async () => {
	db.logClear("health");
	assert.equal(quiet(() => { throw new Error("This extension ctx is stale after session replacement or reload"); }), undefined);
	assert.equal(quiet(() => 7), 7);
	assert.equal(quiet(() => { throw new Error("boom-sync"); }), undefined);
	assert.equal(await quiet(() => Promise.reject(new Error("boom-async"))), undefined);
	assert.equal(await quietAsync(async () => { throw new Error("boom-quietAsync"); }), undefined);
	assert.deepEqual(timerRows().map(r => r.timerError), ["boom-sync", "boom-async", "boom-quietAsync"], "stale errors are not logged");
});

test("a timer error is dropped even when the log write itself fails", () => {
	db.closePhiDb();
	const old = process.env.PHI_HOME; process.env.PHI_HOME = "/dev/null/not-a-dir";
	try { assert.equal(quiet(() => { throw new Error("db down too"); }), undefined); } finally { if (old === undefined) delete process.env.PHI_HOME; else process.env.PHI_HOME = old; }
});

// Another process holds the write lock for 1.5 s (a long transaction); writers in this process wait for it instead of
// throwing "database is locked". Every phi.db table shares phidb's connection, so all of them get its busy wait.
test("writers wait out another process's held write transaction instead of throwing", async () => {
	db.closePhiDb();
	db.kvSet("warm", 1);
	const holder = spawn(process.execPath, ["-e", `
		const { DatabaseSync } = require("node:sqlite");
		const d = new DatabaseSync(${JSON.stringify(db.phiDbPath(H))}); d.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
		d.prepare("INSERT INTO kv(key,value,updated) VALUES('held','1',0)").run(); console.log("held");
		const t = Date.now() + 1500; while (Date.now() < t) {} d.exec("COMMIT");`], { stdio: ["ignore", "pipe", "inherit"] });
	await new Promise(r => holder.stdout.once("data", r));
	const t0 = Date.now();
	db.logAdd("proc-usage", { pid: 1 });
	const { countUse } = await import("../../plugins/core/usage.ts");
	assert.equal(countUse("/x"), true);
	const { recordProbes } = await import("../../plugins/remote/hub/path-probe.ts");
	assert.equal(recordProbes({ device: "d", rows: [{ ts: 1, path: "relay", ok: true, ms: 3 }] }), 1);
	assert.ok(Date.now() - t0 > 1000, "the writes waited for the lock");
	await new Promise(r => holder.once("exit", r));
	const d = new DatabaseSync(db.phiDbPath(H), { readOnly: true });
	assert.equal(d.prepare("SELECT count(*) n FROM path_probe").get().n, 1); d.close();
});

test("phi.db has one connection per process: no other plugin opens its own", () => {
	for (const f of ["plugins/core/usage.ts", "plugins/remote/hub/path-probe.ts"])
		assert.doesNotMatch(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"), /new DatabaseSync/, f);
});
