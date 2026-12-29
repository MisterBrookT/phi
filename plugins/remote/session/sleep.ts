// The Pi's half of session sleep (hub/sleep.ts decides, hub/pi-agent.ts asks): is this Pi busy, and leaving when it is not. Any
// doubt is busy. While it leaves, PHI_SLEEPING=1 tells the plugins that session_shutdown is not the session's end.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { askBusy } from "../../core/busy.ts";
import { sessionEntries } from "../../core/session-cache.ts";
import { tmuxServer } from "../../core/tmux-server.ts";
import { runningHelpers } from "./remote-helpers.ts";

/** What the snapshot says: `since` = last used (a turn, a key, a phone action). */
export interface SleepState { busy?: string; since: number }
interface Deps {
	ctx: () => ExtensionContext | undefined;
	/** A question, dialog or background work the page also shows. */
	open: () => string | undefined;
	/** It is a run's helper: its lead ends it. */
	helper: () => boolean;
	attached?: () => boolean | undefined; now?: () => number; fileExists?: (file: string) => boolean;
}

/** Does a terminal show this Pi? One outside tmux is in a terminal of its own. undefined: tmux gave no answer. */
function inTerminal(env = process.env): boolean | undefined {
	const socket = env.TMUX?.split(",")[0], pane = env.TMUX_PANE;
	if (!socket || !pane) return true;
	try {
		const n = execFileSync("tmux", ["-N", ...tmuxServer(socket), "display-message", "-p", "-t", pane, "#{session_attached}"], { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] }).trim();
		return /^\d+$/.test(n) ? Number(n) > 0 : undefined;
	} catch { return undefined; }
}
const bashRuns = (ctx: ExtensionContext) => sessionEntries(ctx).filter(e => e.type === "message" && e.message?.role === "bashExecution").length;

export function sleepSide(pi: ExtensionAPI, d: Deps) {
	const now = d.now ?? Date.now, exists = d.fileExists ?? existsSync, attached = d.attached ?? inTerminal;
	let since = now(), gone = false, due: number | undefined, bash: number | undefined;
	const used = () => { since = now(); };
	pi.on("session_start", (_e, ctx) => { used(); if (ctx.mode === "tui") ctx.ui.onTerminalInput(() => { used(); return undefined; }); });
	for (const e of ["agent_start", "agent_settled", "session_compact"] as const) pi.on(e as "agent_start", used);
	// A `!` command: Pi writes it to the chat when it ends, also a cancelled one.
	pi.on("user_bash", (_e, ctx) => { used(); bash = bashRuns(ctx); return undefined; });

	/** What Pi itself is doing. */
	const working = (ctx: ExtensionContext): string | undefined => {
		if (!ctx.isIdle()) return "Pi works";
		if (ctx.hasPendingMessages()) return "a message is queued";
		if (bash !== undefined && bashRuns(ctx) <= bash) return "a ! command runs";
		return ctx.ui.getEditorText().trim() ? "the editor has text" : undefined;
	};
	const kept = (ctx: ExtensionContext): string | undefined => {
		const file = ctx.sessionManager.getSessionFile();
		return ctx.mode !== "tui" || d.helper() ? "it is not a session of its own" : file && exists(file) ? undefined : "its chat is not saved";
	};
	const why = (): string | undefined => {
		const ctx = d.ctx();
		if (!ctx) return "it is starting";
		const plugins = askBusy(pi); due = plugins.due;
		return kept(ctx) ?? working(ctx) ?? d.open() ?? plugins.busy;
	};
	const busy = () => { try { return why(); } catch { return "it could not tell"; } };
	/** Asked again right before the end, with what only matters then. */
	const refuses = (limitMs: number): boolean => {
		const t = now();
		if (gone || !(limitMs > 0) || t - since < limitMs || busy() || (due !== undefined && due - t < limitMs)) return true;
		return runningHelpers(d.ctx()?.sessionManager.getSessionFile()).length > 0 || attached() !== false;
	};
	return {
		used,
		state: (): SleepState => { const b = busy(); return { ...(b ? { busy: b } : {}), since }; },
		/** End this Pi if it is still unused; false = it stays. From here on it takes no message: the hub keeps those for the next one. */
		leave(limitMs: number): boolean {
			if (refuses(limitMs)) return false;
			gone = true; process.env.PHI_SLEEPING = "1";
			d.ctx()!.shutdown();
			return true;
		},
		leaving: () => gone,
		/** How the sign-off says it. */
		signOff: (): string | undefined => gone ? `asleep=1${due ? `&due=${due}` : ""}` : undefined,
	};
}
