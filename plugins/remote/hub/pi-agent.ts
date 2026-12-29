// Pi's answers for session sleep (sleep.ts). What the hub sees is enough to leave a Pi alone, never to end it: `stop` asks the
// Pi, which looks again and may refuse (session/sleep.ts).
import { readConfig, type PhiConfig } from "../../core/config.ts";
import type { SleepState } from "../session/sleep.ts";
import type { Agent } from "./sleep.ts";
import type { Launch } from "./stopped.ts";

interface Row { id: string; name: string; busy: boolean; run?: string; waiting?: number; question?: unknown; dialog?: string; stale?: boolean; restored?: boolean; prompts: unknown[]; waiter?: unknown; sleep?: SleepState }

/** What the hub itself sees going on. Its poll must be open and nothing queued, so a Pi that is asked gets that question alone. */
const seen = (s: Row): boolean => s.busy || !!s.run || !!s.waiting || !!s.question || s.dialog !== undefined || !!s.stale || !!s.restored || !s.waiter || s.prompts.length > 0;

export const piAgent = <R extends Row>(o: { session: (id: string) => R | undefined; ask: (s: R, control: object) => unknown; resume: Launch; config?: () => PhiConfig["sleep"] }): Agent => ({
	idleMs(id) {
		const c = o.config?.() ?? readConfig().sleep, s = o.session(id);
		return c.on && s && (!c.only.length || c.only.includes(s.name) || c.only.includes(id)) ? c.minutes * 60_000 : undefined;
	},
	busy(id, idleMs) {
		const s = o.session(id);
		if (!s || seen(s)) return "it works, or is not connected";
		if (!s.sleep) return "its phi is older and does not say";
		return s.sleep.busy ?? (Date.now() - s.sleep.since < idleMs ? "it was just used" : undefined);
	},
	stop: (id, idleMs) => { const s = o.session(id); return s && o.ask(s, { action: "sleep", value: String(idleMs) }); },
	resume: o.resume,
});
