// A turn brook stopped himself: Esc in the terminal, or the page's stop button. Pi saves "Operation aborted" for these and for a reload
// alike, so who stopped it is noted as it happens (tools 2026-12-28): one entry `phi-user-stop` with the time of the answer that was cut
// and the calls that were still open. A call that had ended by then, well or badly, is not in it. Without the entry nobody guesses.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getKeybindings, isKeyRelease } from "@earendil-works/pi-tui";
import { quietly } from "../../core/stale.ts";
import { USER_STOP, type UserStop } from "./remote-state.ts";

/** -> stop(ctx): the page's stop button. */
export function trackUserStop(pi: ExtensionAPI, changed: () => void) {
	const open = new Set<string>();
	let stop: UserStop | undefined;
	/** Called before his key or button acts; what it returns, after: it was a stop when the turn's signal fired between. An Esc that only closes
	 *  a menu is none. */
	const checkStop = (signal: AbortSignal | undefined) => {
		if (!signal || signal.aborted) return () => undefined;
		const calls = [...open];
		return () => { if (signal.aborted) stop = { calls }; };
	};
	pi.on("session_start", (_e, ctx) => {
		open.clear(); stop = undefined;
		// Pi handles the key right after this, in the same task.
		if (ctx.mode === "tui") ctx.ui.onTerminalInput(d => { if (!isKeyRelease(d) && getKeybindings().matches(d, "app.interrupt")) queueMicrotask(quietly(checkStop(ctx.signal))); return undefined; });
	});
	pi.on("agent_start", () => { open.clear(); stop = undefined; });
	pi.on("message_end", ({ message: m }) => {
		if (m.role !== "assistant") return;
		if (stop && m.stopReason === "aborted") stop.timestamp = m.timestamp;
		else for (const p of m.content) if (p.type === "toolCall") open.add(p.id);
	});
	pi.on("tool_execution_end", e => { open.delete(e.toolCallId); });
	// Pi has saved the cut answer by now.
	pi.on("agent_end", () => { if (!stop) return; pi.appendEntry(USER_STOP, stop); stop = undefined; changed(); });
	return (ctx: Pick<ExtensionContext, "signal" | "abort">) => { const done = checkStop(ctx.signal); ctx.abort(); done(); };
}
