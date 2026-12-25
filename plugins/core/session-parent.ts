// brook 12-11: worker sessions nest under the session that started them. The one rule for "who started me", used by the
// hub snapshot (remote/index.ts) and the session's `started` event (remote/session/session-events.ts).
//   1. A helper (subagent) session file sits in <parent session>/<run id>/run-<n>/: that names its parent and run.
//   2. Else a worker started from a session's bash tool (tmux, print mode) inherits PI_SESSION_ID, which Pi's bash tool
//      sets to the calling session. Risk: tmux's global env can carry a stale PI_SESSION_ID from whichever session started
//      the tmux server, so a tmux worker may name an older session; accepted, the id is only used to nest a sidebar row.
//   3. Its own id is no parent (a session that inherited its own id, e.g. after a resume in the same shell).

import { homeRefusal } from "./phi-home.ts";

/** The run a helper session file belongs to: <parent>/<run id>/run-<n>/<file>. */
export function helperRun(sessionFile: string | undefined | null): { parent: string; run: string; child: number } | null {
	const m = /_([\w-]+)\/([0-9a-f-]{36})\/run-(\d+)\/[^/]*$/.exec(String(sessionFile ?? ""));
	return m ? { parent: m[1], run: m[2], child: Number(m[3]) } : null;
}

/** The session that started this one, or null. */
export function sessionParent(sessionFile: string | undefined | null, ownId: string | undefined | null, env: NodeJS.ProcessEnv = process.env): string | null {
	if (homeRefusal()) return null;
	const p = helperRun(sessionFile)?.parent ?? env.PI_SESSION_ID?.trim() ?? "";
	return p && p !== ownId ? p : null;
}

/** `{ parent }` when `p` is a session id, else nothing: what the hub passes through from a snapshot. */
export const parentField = (p: unknown): { parent?: string } => typeof p === "string" && p ? { parent: p.slice(0, 100) } : {};

// brook 12-13 (phi-personal docs/agents.md): the board shows each session's role and the workflow run it works for.
// The `agents` extension (phi-personal) reads PHI_AGENT once at session start, removes it, and keeps the role as a
// `phi-agent` session entry (so /reload, resume and /agent <role> keep it); PHI_RUN=<run>:<state>:<token> marks a subagent.
/** The session's role: its newest `phi-agent` entry, else the PHI_AGENT this process started with. */
export function sessionRole(entries: readonly { type?: string; customType?: string; data?: unknown }[], startEnv: string | undefined): string | undefined {
	for (let i = entries.length - 1; i >= 0; i--) {
		const e = entries[i];
		if (e?.type !== "custom" || e.customType !== "phi-agent" || !e.data || typeof e.data !== "object") continue;
		if ("role" in e.data && typeof e.data.role === "string") return e.data.role.slice(0, 40);
	}
	return startEnv?.trim().slice(0, 40) || undefined;
}
/** PHI_AGENT and PHI_RUN as this process started; read at load, before the agents extension removes PHI_AGENT. */
export const startAgentEnv = (env: NodeJS.ProcessEnv = process.env) => ({ role: env.PHI_AGENT, run: env.PHI_RUN?.trim().slice(0, 200) || undefined });
/** The snapshot fields `role` and `run` (the run id part of PHI_RUN=<run>:<state>:<token>), when set. */
export function agentFields(entries: Parameters<typeof sessionRole>[0], start: { role?: string; run?: string }): { role?: string; run?: string } {
	const role = homeRefusal() ? undefined : sessionRole(entries, homeRefusal(start.role) ? undefined : start.role);
	return { ...(role ? { role } : {}), ...(start.run ? { run: start.run } : {}) };
}
