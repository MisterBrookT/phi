// The Pi of a new chat starts at the first typed letter (12-28: 1.5 to 2.4 s from a send to Pi's first message on brook's setup), so it is
// up when the message is sent. Until then it is no session: what it sends is answered but not registered, so no list, board or restart
// record has it. Sending releases it: "not registered" makes it join at once, and it takes the message from the queue.
// One waits at a time (70 to 105 MB each). One not used in 5 minutes, or replaced by another choice of folder or model, is closed.
import type { ServerResponse } from "node:http";
import { kvGet, kvSet } from "../../core/phidb.ts";
import { quietly } from "../../core/stale.ts";

const KEY = "warm-starts", KEEP_MS = 5 * 60_000, POLL_MS = 25_000;
interface Warm { at: number; closing?: boolean }

export function warmStarts(o: { phiHome?: string; keepMs?: number }) {
	const keepMs = o.keepMs ?? KEEP_MS;
	// A new hub takes them over: without the list their Pis would join it as empty sessions.
	const warm = new Map<string, Warm>(Object.entries(o.phiHome ? kvGet<Record<string, Warm>>(KEY, {}, o.phiHome) ?? {} : {})), polls = new Map<string, () => void>();
	const save = () => { if (o.phiHome) try { kvSet(KEY, Object.fromEntries(warm), o.phiHome); } catch {} };
	const answer = (id: string) => { const f = polls.get(id); polls.delete(id); f?.(); };
	const close = (id: string, w: Warm) => { if (w.closing) return; w.closing = true; save(); answer(id); };
	return {
		has: (id: string) => warm.has(id),
		start(id: string) { for (const [other, w] of warm) if (other !== id) close(other, w); if (!warm.has(id)) { warm.set(id, { at: Date.now() }); save(); } },
		/** It is a session from now on. False when it is none of ours, or is closing. */
		release(id: string): boolean { const w = warm.get(id); if (!w || w.closing) return false; warm.delete(id); save(); answer(id); return true; },
		/** Its Pi ended, or did not start. */
		gone(id: string): boolean { const had = warm.delete(id); if (had) { save(); answer(id); } return had; },
		/** Its Pi's poll: held until something is decided. */
		poll(id: string, res: ServerResponse, send: (status: number, value: unknown) => void) {
			answer(id);
			const say = () => { clearTimeout(timer); if (res.destroyed || res.writableEnded) return; const w = warm.get(id); if (!w) send(404, { error: "not registered" }); else send(200, { prompts: w.closing ? [{ action: "close" }] : [] }); };
			const timer = setTimeout(quietly(() => { if (polls.get(id) === say) polls.delete(id); say(); }), POLL_MS);
			if (warm.get(id)?.closing) return say();
			polls.set(id, say); res.on("close", quietly(() => { clearTimeout(timer); if (polls.get(id) === say) polls.delete(id); }));
		},
		/** Closes what waited too long. One that never answers its close is forgotten after another such time: its Pi is gone. */
		sweep(now = Date.now()) { for (const [id, w] of warm) if (now - w.at > 2 * keepMs) { warm.delete(id); save(); } else if (now - w.at > keepMs) close(id, w); },
	};
}
