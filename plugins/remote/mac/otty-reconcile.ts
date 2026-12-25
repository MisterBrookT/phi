// Keep the hub's session list in step with what is really alive on the Mac.
// Otty is the truth for "alive": a Pi pane exists or it does not. All functions here are pure.

export type PaneState = "processing" | "idle" | "awaiting" | "dead";

export interface OttyPiPane { paneId: string; agent?: string; sessionId: string; name: string; cwd: string; state: PaneState }

/** Otty's agent_session_id is the JSONL basename, e.g. 2026-10-15T09-45-53-909Z_<hub id>. */
export function hubIdOf(agentSessionId: string): string {
  const m = agentSessionId.match(/^\d{4}-\d\d-\d\dT[\d-]+Z_(.+)$/);
  return m ? m[1] : agentSessionId;
}

export function parseOttyPanes(json: string): OttyPiPane[] {
  let data: any;
  try { data = JSON.parse(json)?.data; } catch { return []; }
  if (!Array.isArray(data)) return [];
  return data
    .filter(p => typeof p?.agent === "string" && p.agent && typeof p.agent_session_id === "string" && p.agent_session_id)
    .map(p => ({
      paneId: String(p.id),
      agent: String(p.agent),
      sessionId: hubIdOf(p.agent_session_id),
      name: String(p.process || ""),
      cwd: String(p.cwd || ""),
      state: p.agent_state === "processing" || p.agent_state === "awaiting" ? p.agent_state : "idle",
    }));
}

export interface ReconcileResult {
  /** Live Pi panes the hub has no entry for: show them so the phone sees them. */
  unregistered: OttyPiPane[];
  /** Label per hub session id. */
  states: Record<string, PaneState>;
  /** Hub ids whose pane has been gone longer than the grace: drop them. */
  drop: string[];
  /** When each missing session was first seen missing (carry into the next call). */
  missingSince: Record<string, number>;
}

/**
 * panes === null means Otty could not be asked (not running, timeout): change nothing,
 * so a hiccup never marks every session dead.
 */
export function reconcile(hubIds: string[], panes: OttyPiPane[] | null, now: number, missingSince: Record<string, number>, graceMs = 60_000, connected: (id: string) => boolean = () => false, nameOf: (id: string) => string | undefined = () => undefined): ReconcileResult {
  if (!panes) return { unregistered: [], states: {}, drop: [], missingSince };
  const bySession = new Map(panes.map(p => [p.sessionId, p]));
  const hub = new Set(hubIds);
  const states: Record<string, PaneState> = {}, next: Record<string, number> = {}, drop: string[] = [];
  const claimed = new Set<string>();
  for (const id of hubIds) {
    // Session id first; a connected session whose pane id differs (Claude Code, a resumed file) by pane name.
    const pane = bySession.get(id) ?? (connected(id) ? panes.find(p => !hub.has(p.sessionId) && !claimed.has(p.paneId) && p.name && p.name === nameOf(id)) : undefined);
    if (pane) { claimed.add(pane.paneId); states[id] = pane.state; continue; }
    // A session talking to the hub right now is alive whatever Otty says, wherever it was started (brook 11-17).
    if (connected(id)) continue;
    const since = missingSince[id] ?? now;
    next[id] = since;
    states[id] = "dead";
    if (now - since >= graceMs) drop.push(id);
  }
  return { unregistered: panes.filter(p => (p.agent ?? "Pi") === "Pi" && !hub.has(p.sessionId) && !claimed.has(p.paneId)), states, drop, missingSince: next };
}
