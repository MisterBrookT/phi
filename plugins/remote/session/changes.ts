// A session's update to the hub: only what changed since the last one the hub took (brook 2026-12-29, memory). A whole snapshot is up to
// 1.3 MB, and the hub got one for every step of every session. Both halves are here. Tests: tests/remote/session/changes.test.mjs.
//
// The hub answers a PUT with `rev`. The next PUT may then say `base: rev`, and:
//   messages: a message, or [from, count] for that run of the messages the hub has
//   kept: names of large fields that are the same as before
// A hub that does not have `base` (it restarted, or something else came between) answers 409, and the whole snapshot goes out.
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { RemoteMessage } from "./remote-state.ts";

/** Fields the hub keeps as they come, or cleans the same way twice. */
const LARGE = ["models", "scopedModels", "commands", "rewinds", "outputs"] as const;
type Run = [from: number, count: number];
type Fields = Record<string, unknown> & { messages: RemoteMessage[] };
type Sent = { rev: string; at: Map<string, number>; fields: Map<string, string> };
const hash = (x: unknown) => { const json = JSON.stringify(x); return json === undefined ? "" : createHash("sha1").update(json).digest("base64"); };

/** The Pi's half: remembers a hash per message, not the text. */
export function changedBody() {
	let sent: Sent | undefined, last = "";
	const shorten = (body: Fields, hashes: string[], fields: Map<string, string>, base: Sent) => {
		const messages: (RemoteMessage | Run)[] = [];
		let run: Run | undefined;
		hashes.forEach((h, i) => {
			const at = base.at.get(h);
			if (at === undefined) { run = undefined; messages.push(body.messages[i]); }
			else if (run && run[0] + run[1] === at) run[1]++;
			else messages.push(run = [at, 1]);
		});
		const kept = [...fields].flatMap(([k, h]) => h && base.fields.get(k) === h ? [k] : []);
		return { ...body, ...Object.fromEntries(kept.map(k => [k, undefined])), messages, base: base.rev, kept };
	};
	return {
		/** `same`: equal to the last one the hub took. `send`: puts it, whole when the hub asks for that, and gives the hub's answer. */
		next(body: Fields) {
			const hashes = body.messages.map(hash), fields = new Map(LARGE.map(k => [k as string, hash(body[k])])), { messages: _m, ...rest } = body;
			const all = hash([rest, hashes]);
			const json = () => JSON.stringify(sent ? shorten(body, hashes, fields, sent) : body);
			return {
				same: all === last,
				async send(put: (json: string) => Promise<Response>): Promise<{ fresh?: boolean; rev?: unknown }> {
					let res = await put(json());
					if (res.status === 409) { sent = undefined; res = await put(json()); }
					if (!res.ok) throw new Error(String(res.status));
					const got = await res.json().catch(() => ({})) as { rev?: unknown };
					last = all; sent = typeof got.rev === "string" ? { rev: got.rev, at: new Map(hashes.map((h, i) => [h, i])), fields } : undefined;
					return got;
				},
			};
		},
		/** The hub took one, and nothing went wrong since. */
		known: () => last !== "",
		/** The next one goes out whole. */
		forget() { sent = undefined; last = ""; },
	};
}

/** The hub's half. A rev names one list of messages, so it is gone when the session gets another list. */
export function changeTaker() {
	const revs = new WeakMap<object, string>();
	const runOf = (x: unknown, have: RemoteMessage[]): RemoteMessage[] | undefined => {
		const [from, count] = x as Run;
		return Number.isInteger(from) && Number.isInteger(count) && from >= 0 && count > 0 && from + count <= have.length ? have.slice(from, from + count) : undefined;
	};
	return {
		/** The whole snapshot; undefined when this hub cannot make it whole (409). */
		whole<T extends Record<string, unknown>>(input: T, old: ({ messages: RemoteMessage[] } & object) | undefined): T | undefined {
			const { base, kept, ...rest } = input;
			if (base === undefined) return input;
			if (!old || revs.get(old.messages) !== base || !Array.isArray(input.messages)) return undefined;
			const messages: unknown[] = [];
			for (const m of input.messages) { const run = Array.isArray(m) ? runOf(m, old.messages) : [m]; if (!run) return undefined; messages.push(...run); }
			const names = Array.isArray(kept) ? LARGE.filter(k => kept.includes(k)) : [];
			return { ...rest, ...Object.fromEntries(names.map(k => [k, (old as Record<string, unknown>)[k]])), messages } as unknown as T;
		},
		/** The rev of what the session has now; undefined when the hub left some of it out. */
		rev(messages: RemoteMessage[], sentCount: number): string | undefined {
			if (messages.length !== sentCount) return undefined;
			const rev = randomUUID(); revs.set(messages, rev); return rev;
		},
	};
}

/** The messages again, each one that did not change as the object the hub already has: a session is held once, not twice while the old one waits to be freed. */
export function reuse(messages: RemoteMessage[], old: RemoteMessage[] | undefined): RemoteMessage[] {
	if (!old?.length) return messages;
	const by = new Map(old.map(m => [m.id, m]));
	return messages.map(m => { const o = by.get(m.id); return o && (o === m || isDeepStrictEqual(o, m)) ? o : m; });
}
