// Session sleep (brook 2026-12-29): a session unused for a while ends its agent process but stays in the list, and wakes when
// needed. The hub decides when, for any agent; an agent is the four answers below. Asleep is a mark on a stopped row
// (stopped.ts), and waking is its one way to start a session. Tests: tests/remote/hub/flow-session-sleep.test.mjs.
import { randomUUID } from "node:crypto";
import { quietAsync, quietly } from "../../core/stale.ts";
import { parentField } from "../../core/session-parent.ts";
import type { sendQueue } from "./send-queue.ts";
import type { Body } from "./hub-input.ts";
import { removeRequest, type Launch, type stoppedSessions, type StoppedRow } from "./stopped.ts";

export interface Agent {
	/** Unused for this long, a session may sleep; undefined = never. */
	idleMs(id: string): number | undefined;
	/** Why it may not sleep now, as far as the hub knows. Any doubt is a reason. */
	busy(id: string, idleMs: number): string | undefined;
	/** Ask the process to end. It looks again and may refuse; when it goes, it signs off as asleep. */
	stop(id: string, idleMs: number): unknown;
	/** Start its process on the saved session. */
	resume: Launch;
}
type Stopped = ReturnType<typeof stoppedSessions>;
type Answer = [number, unknown];
/** A page on screen reads its session again every minute (web/core/js/15-shell-ui.ts). */
const OPEN_MS = 150_000;
/** After a refusal. */
const ASK_AGAIN_MS = 60_000;
/** How long a wake waits for something in its way (its old process still ends). */
const WAKE_MS = 60_000;
/** A read waits this long for the process; then the page asks again. */
const READ_WAIT_MS = 3_000;

export function sleeper(o: { agent: Agent; stopped: Stopped; ids: () => Iterable<string>; openMs?: number }) {
	const { agent, stopped } = o, born = Date.now(), openMs = o.openMs ?? OPEN_MS;
	const openAt = new Map<string, number>(), asked = new Map<string, number>(), wanted = new Map<string, number>(), waking = new Map<string, Promise<boolean>>();
	const row = (id: string): StoppedRow | undefined => { const r = stopped.last(id); return r?.asleep ? r as StoppedRow : undefined; };
	const start = async (id: string): Promise<boolean> => {
		stopped.sweep();
		const r = row(id);
		if (!r || !stopped.has(id)) return false; // its process still ends: the next sweep tries again
		const a = await stopped.begin({ id, name: r.name, parent: r.parent ?? "" }, agent.resume);
		if (a.status === 409) return false;
		const up = !!a.up && await a.up;
		if (!up) stopped.awake(id);
		return up;
	};
	/** Start a sleeping session, once however many ask; true when it is up. What stands in the way for too long is told on the stopped row. */
	const wake = (id: string): Promise<boolean> => {
		if (!row(id)) return Promise.resolve(false);
		if (!wanted.has(id)) wanted.set(id, Date.now() + WAKE_MS);
		const going = waking.get(id) ?? start(id).finally(() => waking.delete(id));
		waking.set(id, going);
		return going;
	};
	const wakes = (now: number) => {
		for (const r of stopped.list()) if (r.asleep && r.due && r.due <= now) void quietAsync(() => wake(r.id));
		for (const [id, until] of wanted) {
			if (!row(id)) wanted.delete(id);
			else if (now > until && !waking.has(id)) { wanted.delete(id); stopped.awake(id); }
			else void quietAsync(() => wake(id));
		}
	};
	const sleeps = (now: number) => {
		for (const id of o.ids()) {
			const idleMs = agent.idleMs(id);
			if (idleMs === undefined || now - (openAt.get(id) ?? born) < openMs || now - (asked.get(id) ?? 0) < ASK_AGAIN_MS || agent.busy(id, idleMs)) continue;
			asked.set(id, now);
			void quietAsync(async () => agent.stop(id, idleMs));
		}
	};
	return {
		asleep: (id: string) => !!row(id), wake,
		/** A device shows it now. */
		opened: (id: string) => { openAt.set(id, Date.now()); },
		sweep() { const now = Date.now(); wakes(now); sleeps(now); },
	};
}

export interface Mark { asleep: true; /** When it wakes by itself (epoch ms). */ due?: number }
/** What a Pi's sign-off says when it goes to sleep. */
export function markOf(query: URLSearchParams): Mark | undefined {
	const due = Number(query.get("due"));
	return query.get("asleep") === "1" ? { asleep: true, ...(due > 0 ? { due } : {}) } : undefined;
}

/** A sleeping session in the session list: its row, without what only its process knows. */
export const asleepRow = (r: StoppedRow & { starting?: boolean }) => ({ id: r.id, name: r.name, named: !!r.named, cwd: r.cwd, busy: false, ...parentField(r.parent), waiting: 0, updatedAt: r.stopped, createdAt: r.createdAt, preview: "", asleep: true, ...(r.starting ? { starting: true } : {}) });

/** What a request to a sleeping session does. undefined: it is up, go on as with any session. */
export function asleepRequests<P>(o: { sleep: ReturnType<typeof sleeper>; stopped: Stopped; queue: ReturnType<typeof sendQueue<P>>; sessionsDir?: string; closed: (id: string) => void }) {
	const { sleep, stopped, queue } = o;
	/** Its message waits in the send queue, saved, and goes to the process that comes up. */
	const say = (id: string, input: Body): [number, Record<string, unknown>] => {
		const t = { id, prompts: queue.away(id)?.prompts ?? [] }, r = queue.add(t, input, false);
		if (r[0] < 300) { queue.hold(t); void quietAsync(() => sleep.wake(id)); }
		return r;
	};
	const answer = async (key: string, id: string, input: () => Promise<Body>, open: boolean): Promise<Answer | undefined> => {
		if (key === "read") return read(id, open);
		const b = await input();
		return key === "prompt" ? say(id, b) : action(id, b);
	};
	const read = async (id: string, open: boolean): Promise<Answer | undefined> => {
		if (!open) return [404, { error: "this session is asleep" }];
		sleep.opened(id);
		const up = await Promise.race([sleep.wake(id), new Promise<false>(ok => setTimeout(quietly(() => ok(false)), READ_WAIT_MS).unref())]);
		return up ? undefined : [503, { error: "this session is waking up" }];
	};
	const action = async (id: string, input: Body): Promise<Answer> => {
		if (input.action !== "close" && input.action !== "delete") return [409, { error: "This session is asleep. Open it, then try again." }];
		const r = await removeRequest({ id, file: input.action === "delete" }, stopped, o.sessionsDir);
		if (r.status === 200) o.closed(id);
		return [r.status === 200 ? 202 : r.status, r.body];
	};
	return {
		say: (id: string, text: string) => say(id, { text, cid: randomUUID() })[0] < 300,
		/** For any session: notes a read of a page on screen, and answers for a sleeping one. */
		async before(key: string, id: string, input: () => Promise<Body>, query: URLSearchParams): Promise<Answer | undefined> {
			const open = query.get("open") === "1";
			if (sleep.asleep(id)) return answer(key, id, input, open);
			if (open) sleep.opened(id);
			return undefined;
		},
	};
}
