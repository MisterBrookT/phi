// This Pi session's events in the system-wide log (state/index.ts, ~/.phi/state/events/session/<id>.jsonl): started (name, cwd,
// pid, model, parent), model, busy/idle, one `tool` line per call (tool, short label, ms, ok), reload, ended (how: SIGTERM or
// SIGHUP, ctrl+d, ctrl+c, quit, or Pi's own reason when another session takes its place: new, resume, fork). The new page's
// sidebar lists sessions from it (apps/phi-term-host/src/sessions.rs). Never message text or a command's arguments.
// The writer came from pi-x (2026-12-25). An older pi-x still has its own, which asks `phi:host:state` for its write function at
// every event: it gets one that does nothing, so each event is written once whatever loads first. index.ts registers this
// after services.ts, which hands out the add-on's own write function: the last answer wins.
// pi-x's `turn` and `account` events in the same files come from its account plugin and are not touched.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isKeyRelease, matchesKey } from "@earendil-works/pi-tui";
import { commandLabel } from "../../../state/agents.ts";
import { emit } from "../../../state/index.ts";
import { backgroundState } from "../../core/background-state.ts";
import { helperRun, sessionParent } from "../../core/session-parent.ts";
import { quiet } from "../../core/stale.ts";
import { sessionEnded } from "../../core/start-claim.ts";
import { endingSignal } from "./sign-off.ts";

type Model = { model: string | null; provider: string | null };
const modelOf = (m: { id?: unknown; provider?: unknown } | undefined): Model => m ? { model: String(m.id ?? null), provider: String(m.provider ?? null) } : { model: null, provider: null };

/** Who started this session (core/session-parent.ts); a helper's file path also names its run. */
function origin(id: string, file: string | undefined): { parent?: string; run?: string; child?: number } {
	const parent = sessionParent(file, id), helper = helperRun(file);
	return { ...(parent ? { parent } : {}), ...(helper ? { run: helper.run, child: helper.child } : {}) };
}

export function registerSessionEvents(pi: ExtensionAPI): void {
	pi.events.on("phi:host:state", bag => { if (bag && typeof bag === "object") Object.assign(bag, { emit: () => undefined, commandLabel }); });
	let id: string | undefined, busy = false, last = "", key = "";
	endingSignal(); // from here on a signal is noted
	const calls = new Map<string, { at: number; label: string }>();
	const put = (event: string, fields: Record<string, unknown> | (() => Record<string, unknown>) = {}) => { if (!id) return; try { emit("session", id, event, { fields: typeof fields === "function" ? fields() : fields }); } catch { /* the log never breaks a session */ } };
	// The selected model can be a router alias (auto); the reply says which model really answered. Only changes are events.
	const model = (m: Model, extra: Record<string, unknown>) => { const k = `${m.provider}/${m.model}`; if (k === last) return; last = k; put("model", { ...m, ...extra }); };
	// What an idle agent still has open: the gap until it works again is waiting, not rest.
	const open = () => { try { const s = backgroundState(pi); return [s.running ? "job" : "", s.subagents ? "subagent" : ""].filter(Boolean); } catch { return []; } };

	pi.on("session_start", (e, ctx) => {
		id = ctx.sessionManager.getSessionId(); last = ""; busy = false; key = "";
		// Pi says "quit" for /quit and for a key alike: the last key pressed tells them apart.
		if (ctx.mode === "tui") ctx.ui.onTerminalInput(d => { if (!isKeyRelease(d)) key = d; return undefined; });
		const own = id, manager = ctx.sessionManager;
		put("started", () => ({ name: manager.getSessionName() ?? null, cwd: ctx.cwd, pid: process.pid, ...modelOf(ctx.model), ...(e.reason ? { reason: e.reason } : {}), ...origin(own, manager.getSessionFile()) }));
	});
	pi.on("model_select", e => model(modelOf(e.model), { selected: true }));
	pi.on("turn_end", e => { const m = e.message; if (m.role === "assistant" && m.model) model({ model: m.model, provider: m.provider || null }, { answered: true }); });
	pi.on("agent_start", () => { busy = true; put("busy"); });
	pi.on("agent_end", () => { busy = false; const o = open(); put("idle", o.length ? { open: o } : {}); });
	// The end event carries no arguments: the label is taken at the start.
	pi.on("tool_execution_start", e => { calls.set(e.toolCallId, { at: Date.now(), label: commandLabel(e.args?.command) }); });
	pi.on("tool_execution_end", e => {
		const call = calls.get(e.toolCallId), took = (e as { durationMs?: unknown }).durationMs; calls.delete(e.toolCallId);
		put("tool", { tool: e.toolName.slice(0, 40), ...(call?.label ? { label: call.label } : {}), ms: typeof took === "number" ? Math.round(took) : call ? Date.now() - call.at : null, ok: !e.isError });
	});
	// A /reload or a restart onto a new release (PHI_RESTARTING) keeps the process, so the session has not ended: readers would
	// hide a live one (brook 12-24). A turn it cut off is no longer busy.
	pi.on("session_shutdown", e => {
		const ended = id;
		if (ended && e.reason !== "reload" && process.env.PHI_RESTARTING !== "1") void quiet(() => sessionEnded(ended));
		if (e.reason === "reload" || process.env.PHI_RESTARTING === "1") { if (busy) put("idle"); put("reload", { midTurn: busy }); }
		else if (process.env.PHI_SLEEPING === "1") put("asleep"); // its row stays, and it comes back (sleep.ts)
		else put("ended", { how: endingSignal() ?? (e.reason === "quit" ? (["ctrl+d", "ctrl+c"] as const).find(k => matchesKey(key, k)) ?? "quit" : e.reason) });
		id = undefined; calls.clear();
	});
}
