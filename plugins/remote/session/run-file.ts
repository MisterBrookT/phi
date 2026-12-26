// ~/.phi/run/<pid>.json: one file per Pi process, with remote on or off. The release cleanup (scripts/release.mjs) keeps the
// release folder it names; the release watch (scripts/release-watch.mjs) takes a session's pid from it.
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { userPhi } from "../../core/phi-home.ts";

/** Which Phi code this process runs: commit, code fingerprint, and root, the folder it loads from. */
export type Loaded = { commit?: string; code: string; loadedAt: number; root?: string };
type Session = { mode: string; sessionManager: { getSessionId(): string } };

const phiRunDir = () => join(userPhi(), "run");
// On globalThis: a /reload loads this module again, and a subagent can run in its parent's process with its own copy.
const KEY = Symbol.for("phi.run-file.sessions");
const shared = globalThis as unknown as Record<symbol, Set<object> | undefined>;
const open = () => shared[KEY] ??= new Set<object>();

/** The process's main session owns the file. A subagent in the same process (mode "print", another session open) neither
 *  rewrites nor deletes it; in a process that runs only subagents, the first writes it and the last one out deletes it, and
 *  the file says `oneShot`: such a process ends with its task and never reloads. */
export function runFile(loaded: Loaded, dir = phiRunDir(), pid = process.pid) {
	const self = {}, file = join(dir, `${pid}.json`);
	return {
		start(session: Session) {
			open().delete(self);
			const main = session.mode !== "print" || open().size === 0;
			open().add(self);
			if (!main) return;
			try { mkdirSync(dir, { recursive: true }); writeFileSync(file, JSON.stringify({ pid, sessionId: session.sessionManager.getSessionId(), ...loaded, ...(session.mode === "print" ? { oneShot: true } : {}) })); } catch { /* the next start writes it */ }
		},
		/** Only a real quit deletes it: after /reload, /new, /resume, /fork or a restart the same pid writes it again. */
		stop(session: { mode: string }, reason: string) {
			open().delete(self);
			if (reason !== "quit" || process.env.PHI_RESTARTING === "1" || (session.mode === "print" && open().size > 0)) return;
			try { unlinkSync(file); } catch { /* already gone */ }
		},
	};
}
