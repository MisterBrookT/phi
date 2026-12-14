// brook 11-10: one line per phone/web request so the next audit can measure which phone features are used.
// Fields: ts, method, path, status, ms. Never bodies, queries or tokens. Rotated to access.log.1 around 5 MB.
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

// Under PHI_HOME like every other Phi file. brook 12-12: test hubs (the deploy gate's flow-term run, ~1800 lines a run) wrote
// into the live log, and a release rollback was blamed on "45 req/s from the page" that were really those tests.
const accessLogPath = () => join(process.env.PHI_HOME ?? join(homedir(), ".phi"), "remote/access.log");
const LIMIT = 5 * 1024 * 1024;

export function logAccess(e: { method?: string; path: string; status: number; ms: number }, file = accessLogPath()): void {
	try {
		mkdirSync(dirname(file), { recursive: true });
		try { if (statSync(file).size > LIMIT) renameSync(file, `${file}.1`); } catch { /* no log yet */ }
		const line = { ts: new Date().toISOString(), method: e.method ?? "", path: e.path.split("?")[0].slice(0, 300), status: e.status, ms: Math.round(e.ms) };
		appendFileSync(file, JSON.stringify(line) + "\n");
	} catch { /* logging never breaks a request */ }
}
