// What the hub does not hold of a session (all but its newest 200 messages) it asks of the session's own Pi: the question goes out with
// the Pi's long poll, the answer comes back as a PUT, and only passes through. The Pi's half is session/older-read.ts.
import { quietly } from "../../core/stale.ts";
import { wholeText, type OlderAsk, type OlderPage } from "../session/older-read.ts";
import { remoteMessagesIn, type RemoteMedia, type RemoteMessage } from "../session/remote-state.ts";

type Question = Omit<OlderAsk, "n">;
interface Open { id: string; done: (answer: unknown) => void }

/** `wake`: end the Pi's waiting poll, so it takes the question. An answer that is not there in `limitMs` is undefined, as for a session with no Pi. */
export function olderAsks(wake: (id: string) => void, { askMs: limitMs = 8_000 }: { askMs?: number } = {}) {
	const waiting = new Map<string, OlderAsk[]>(), open = new Map<number, Open>(), able = new Set<string>();
	let last = 0;
	const ask = (id: string, question: Question): Promise<unknown> => {
		if (!able.has(id)) return Promise.resolve(undefined);
		const n = ++last;
		return new Promise(resolve => {
			const done = (answer: unknown) => { clearTimeout(timer); open.delete(n); waiting.set(id, (waiting.get(id) ?? []).filter(q => q.n !== n)); resolve(answer); };
			const timer = setTimeout(quietly(() => done(undefined)), limitMs);
			open.set(n, { id, done });
			waiting.set(id, [...waiting.get(id) ?? [], { ...question, n }]);
			wake(id);
		});
	};
	/** One read of a session (GET /api/sessions/<id>): ?tool=<id> is one step, thought or block in full; ?ahead=<message id> the messages before
	 *  the oldest one the phone holds, numbered down from its number (below zero is fine); anything else is `since`. */
	const read = async (session: { id: string; messages: RemoteMessage[] }, q: URLSearchParams, since: (id: string, q: URLSearchParams) => object): Promise<[number, unknown]> => {
		const tool = q.get("tool"), ahead = q.get("ahead");
		if (tool) {
			const whole = wholeText(session.messages, tool) ?? await ask(session.id, { whole: tool });
			return whole ? [200, whole] : [404, { error: "tool not found" }];
		}
		const answer = since(session.id, q);
		if (!ahead || "reset" in answer) return [200, answer];
		const page = await ask(session.id, { before: ahead }) as Partial<OlderPage> | undefined;
		if (!page) return [200, { ...answer, changed: [], away: true }];
		const messages = remoteMessagesIn(page.messages), from = (Number(q.get("before")) || 0) - messages.length;
		return [200, { ...answer, changed: messages.map((m, i) => [from + i, m]), more: !!page.more, ...(page.gone ? { gone: true } : {}) }];
	};
	return {
		ask, read,
		media: async (id: string, image: string) => await ask(id, { media: image }) as RemoteMedia | undefined,
		/** The Pi polled; `can`: its version answers questions. */
		polled(id: string, can: boolean) { if (can) able.add(id); else able.delete(id); },
		has: (id: string) => !!waiting.get(id)?.length,
		take(id: string): { asks?: OlderAsk[] } { const asks = waiting.get(id); waiting.delete(id); return asks?.length ? { asks } : {}; },
		/** PUT /agent/<id>/asked/<n>: an answer. */
		async answered(path: string, body: () => Promise<{ answer?: unknown }>): Promise<boolean> {
			const [, id, n] = /^\/agent\/([^/]+)\/asked\/(\d+)$/.exec(path) ?? [];
			if (!id) return false;
			const { answer } = await body(), q = open.get(Number(n));
			if (q?.id === decodeURIComponent(id)) q.done(answer);
			return true;
		},
		/** The session left: nobody will answer. */
		drop(id: string) { able.delete(id); for (const q of [...open.values()]) if (q.id === id) q.done(undefined); waiting.delete(id); },
	};
}
