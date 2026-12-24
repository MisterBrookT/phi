// Did brook close this Pi on purpose (/quit, Ctrl+D, Ctrl+C twice, page Close or Delete, `session end`), or was it killed?
// Pi's session_shutdown says reason "quit" for both. On a real quit Pi puts the terminal back (raw mode off) before that event;
// on a signal or a lost terminal the event comes first, raw mode still on (probed 2026-12-24, all seven ways). Raw mode is also
// off while an external editor has the terminal, so a signal seen by this process always wins. Any doubt is "no": the hub then
// keeps the row (a wrong `stopped` row is better than a lost one).
import { quietly } from "../../core/stale.ts";

const SIGNALS = ["SIGTERM", "SIGHUP"] as const;

export function closeWatch(proc: Pick<NodeJS.Process, "on" | "off"> & { stdin: { isRaw?: boolean } } = process) {
	let signalled = false, on = false;
	const seen = quietly(() => { signalled = true; });
	return {
		/** From session_start, in the terminal UI only: Pi has its own handlers there, so this listener never swallows a signal. */
		start(mode: string) { if (!on && mode === "tui") { on = true; for (const s of SIGNALS) proc.on(s, seen); } },
		/** At session_shutdown, after an await (Pi's own signal handler may run before `seen`). */
		closed: (reason: string) => on && reason === "quit" && !signalled && proc.stdin.isRaw === false,
		stop() { on = false; for (const s of SIGNALS) proc.off(s, seen); },
	};
}
