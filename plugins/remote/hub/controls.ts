// Stop, a command or an action from the page (tools 2026-12-26: "a lost one must not be silent"). None is ever handed out twice: a
// second Stop could hit the wrong turn. So the page's request is answered only when the Pi says it has it, before the Pi runs
// it. No word in time: the page shows an error and the control is void. The Pi asks for each one whether it still counts, so a
// late one does not run after the page said so.
import { randomUUID } from "node:crypto";
import { quietly } from "../../core/stale.ts";

type Row = { id: string; prompts: unknown[] };
const UNCONFIRMED = "Pi did not confirm it. Check, then try again.";

export function controls<R extends Row>(wake: (session: R) => void, waitMs = 5_000) {
	const waiting = new Map<string, (ok: boolean) => void>(), able = new Set<string>();
	return {
		/** A poll began: does this Pi confirm controls? One on older code does not, and is answered for at once, as before. */
		polled: (id: string, confirms: boolean) => { if (confirms) able.add(id); else able.delete(id); },
		async send(session: R, control: object): Promise<[number, Record<string, unknown>]> {
			if (!able.has(session.id)) { session.prompts.push(control); wake(session); return [202, { queued: true }]; }
			const ctl = randomUUID(), sent = { ...control, ctl };
			const ok = await new Promise<boolean>(resolve => {
				const timer = setTimeout(quietly(() => settle(false)), waitMs), settle = (v: boolean) => { clearTimeout(timer); waiting.delete(ctl); resolve(v); };
				waiting.set(ctl, settle);
				session.prompts.push(sent); wake(session);
			});
			// Every newer row of this session shares this array (remote-hub.ts, PUT).
			const i = session.prompts.indexOf(sent); if (i >= 0) session.prompts.splice(i, 1);
			return ok ? [202, { queued: true }] : [504, { error: UNCONFIRMED }];
		},
		/** The Pi has these and is about to run them: which ones still count. */
		taken: (ids: unknown): string[] => (Array.isArray(ids) ? ids : []).filter((id): id is string => { const settle = typeof id === "string" && waiting.get(id); if (!settle) return false; settle(true); return true; }),
	};
}
