// brook 11-20: "Hand-edited -> one config file. Everything code writes -> SQLite db." $PHI_HOME/phi.db holds small
// state every process (hub, sessions, daemon) shares: kv(key, value json, updated) and log(at, kind, data json).
// WAL + busy_timeout so many processes read and write at once. Log rows older than 90 days are pruned.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { homeRefusal, phiHome } from "./phi-home.ts";

export const LOG_KEEP_MS = 90 * 86400_000;
const home = phiHome;
export const phiDbPath = (h = home()) => join(h, "phi.db");
const dbs = new Map<string, DatabaseSync>();
/** How long a writer waits for the lock. Writes are single small rows, so a long wait only happens under heavy load. */
export const BUSY_MS = 30_000;
/** The connection settings that let many processes share phi.db (tests check them). */
export function phiDbSettings(h = home()) {
	const d = open(h), one = (q: string) => Object.values(d.prepare(q).get() ?? {})[0];
	return { journal: one("PRAGMA journal_mode"), synchronous: one("PRAGMA synchronous"), busyMs: one("PRAGMA busy_timeout") };
}

/** h = the Phi home (default $PHI_HOME or ~/.phi); tests pass their own. The one connection to phi.db per process:
 *  other tables (usage, path_probe) use it too, so every writer has the same busy wait (brook 12-10: path_probe's own
 *  connection waited 5 s). */
export function open(h = home()): DatabaseSync {
	const p = phiDbPath(h);
	let db = dbs.get(p);
	if (db) return db;
	mkdirSync(h, { recursive: true });
	db = new DatabaseSync(p);
	// busy_timeout first: several processes opening a new db at once must wait, not fail on the WAL switch.
	db.exec(`PRAGMA busy_timeout=${BUSY_MS}`);
	for (let i = 0; ; i++) try { db.exec("PRAGMA journal_mode=WAL"); break; } catch (e) { if (i > 50) throw e; const t = Date.now() + 20; while (Date.now() < t) { /* brief wait */ } }
	// brook 12-09 ("database is locked" on 2-core CI runners, 3 processes appending): with synchronous=FULL every commit
	// fsyncs the WAL while holding the write lock, so on a slow disk a waiter starved past 5 s. NORMAL is SQLite's advice
	// for WAL (still safe against app crashes; a power cut may lose the last commits, never corrupts).
	db.exec("PRAGMA synchronous=NORMAL");
	db.exec(`CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT, updated INTEGER);
		CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY, at INTEGER, kind TEXT, data TEXT);
		CREATE INDEX IF NOT EXISTS log_kind_at ON log(kind, at);`);
	dbs.set(p, db);
	return db;
}
export function closePhiDb() { for (const d of dbs.values()) try { d.close(); } catch {} dbs.clear(); }

export function kvGet<T = any>(key: string, fallback?: T, h = home()): T {
	try { const r = open(h).prepare("SELECT value FROM kv WHERE key=?").get(key) as any; return r ? JSON.parse(r.value) : fallback as T; } catch { return fallback as T; }
}
function writable(h: string) {
	const reason = homeRefusal(undefined, h);
	if (reason) throw new Error(reason);
	return open(h);
}
export function kvSet(key: string, value: unknown, h = home()): void {
	writable(h).prepare("INSERT INTO kv(key,value,updated) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated=excluded.updated").run(key, JSON.stringify(value), Date.now());
}
export function kvDel(key: string, h = home()): void { writable(h).prepare("DELETE FROM kv WHERE key=?").run(key); }
export function logAdd(kind: string, data: unknown, at = Date.now(), h?: string): void {
	open(h).prepare("INSERT INTO log(at,kind,data) VALUES(?,?,?)").run(at, kind, JSON.stringify(data));
}
export function logRead(kind: string, since = 0, h?: string): { at: number; data: any }[] {
	try { return (open(h).prepare("SELECT at, data FROM log WHERE kind=? AND at>=? ORDER BY id").all(kind, since) as any[]).map(r => ({ at: r.at, data: JSON.parse(r.data) })); } catch { return []; }
}
/** Kinds kept shorter than LOG_KEEP_MS (brook 11-20: the CPU/memory samples keep ~7 days). */
export const LOG_KEEP_KIND_MS: Record<string, number> = { "proc-usage": 7 * 86400_000 };
export function prune(now = Date.now(), h?: string): void {
	const d = open(h); d.prepare("DELETE FROM log WHERE at<?").run(now - LOG_KEEP_MS);
	for (const [k, ms] of Object.entries(LOG_KEEP_KIND_MS)) d.prepare("DELETE FROM log WHERE kind=? AND at<?").run(k, now - ms);
}

/** Drop every log row of a kind (tests and resets). */
export function logClear(kind: string, h?: string): void { open(h).prepare("DELETE FROM log WHERE kind=?").run(kind); }
