// POST /api/launch: the one way a new session starts, for the page, the phone and the session tool's `start`.
// Body: path, and any of id, prompt, model, warm (the page) and name, tmuxName, parent, role (`session start`).
// 202 started; 400 what is wrong; 409 the folder has its sessions (per-folder.ts): { error, session: { id, name } }.
import { readConfig } from "../../core/config.ts";
import { launchableFolder } from "../mac/remote-mac.ts";
import type { Body } from "./hub-input.ts";
import { pageStarter } from "./page-start.ts";
import { folderLimit } from "./per-folder.ts";
import type { sendQueue } from "./send-queue.ts";
import type { warmStarts } from "./warm-start.ts";

type Launch = (dir: string, session?: string, first?: { prompt?: string; model?: string; sessionId?: string; name?: string; tmuxName?: string; env?: Record<string, string> }) => Promise<void>;
type Answer = [status: number, body: Record<string, unknown>];

/** What `session start` says about the session it starts: the pattern each must match, and the words when it does not. */
const FIELDS = {
	name: [/^(?=.*\S)[^\n]{1,100}$/, "1 to 100 characters"],
	tmuxName: [/^[^.:\s][^.:]{0,99}$/, "1 to 100 characters, no . or :"],
	parent: [/^[\w-]{0,100}$/, "a session id, or empty for none"],
	role: [/^(plain|meta|desk)$/, "plain, meta or desk"],
} as const;
function startedAs(b: Body): string | { name?: string; tmuxName?: string; env?: Record<string, string> } {
	const got: Partial<Record<keyof typeof FIELDS, string>> = {};
	for (const [key, [ok, words]] of Object.entries(FIELDS) as [keyof typeof FIELDS, readonly [RegExp, string]][]) {
		const v = b?.[key];
		if (v === undefined) continue;
		if (typeof v !== "string" || !ok.test(v)) return `${key}: ${words}`;
		got[key] = v;
	}
	const env: Record<string, string> = {};
	if (got.parent !== undefined) env.PI_SESSION_ID = got.parent;
	if (got.role && got.role !== "plain") env.PHI_AGENT = got.role;
	return { ...(got.name ? { name: got.name.trim() } : {}), ...(got.tmuxName ? { tmuxName: got.tmuxName } : {}), ...(Object.keys(env).length ? { env } : {}) };
}

/** The request, checked. A string = what is wrong with it.
 *  New chat: the first message (and model) start Pi, so nothing runs until brook sends. The page picks the session's id (page-start.ts). */
function read(b: Body) {
	const as = startedAs(b);
	if (typeof as === "string") return as;
	const prompt = typeof b?.prompt === "string" && b.prompt.trim() ? b.prompt.slice(0, 100_000) : undefined;
	const model = typeof b?.model === "string" && /^[\w.:/-]{1,120}$/.test(b.model) ? b.model : undefined;
	return { as, prompt, model, id: typeof b?.id === "string" ? b.id : "", typing: b?.warm === true };
}

export function launcher<P>(d: {
	options: { launch?: Launch; perFolder?: () => number; home?: string; sessionsDir?: string; stopped?: { panes?: () => Promise<string[]> } };
	warm: ReturnType<typeof warmStarts>; queue: ReturnType<typeof sendQueue<P>>;
	live: (id: string) => boolean; rows: Parameters<typeof folderLimit>[0]["rows"];
}): (b: Body) => Promise<Answer> {
	const { options, warm, queue } = d;
	const pageStart = pageStarter({ live: d.live, panes: options.stopped?.panes, sessionsDir: options.sessionsDir });
	const folders = folderLimit({ limit: () => options.perFolder?.() ?? readConfig().sessions.perFolder, rows: d.rows });
	/** Typing has begun: its Pi starts, and is no session until the send, which comes with the same id (warm-start.ts) and waits
	 *  in the queue. True when the message is there, also when that Pi is gone and another starts now. */
	const queued = (id: string, prompt: string | undefined, typing: boolean) => {
		if (typing) warm.start(id);
		else if (warm.release(id) && prompt) { const t = { id, prompts: [] }; queue.add(t, { text: prompt, cid: id }, false); queue.hold(t); }
		return !!queue.away(id);
	};
	return async b => {
		const { launch } = options;
		if (!launch) return [404, { error: "starting sessions is unavailable" }];
		const dir = await launchableFolder(b?.path, options.home, options.sessionsDir);
		if (!dir) return [400, { error: "choose a folder in your home directory" }];
		const asked = read(b);
		if (typeof asked === "string") return [400, { error: asked }];
		const { id, typing, prompt, model, as } = asked;
		const full = folders.take(id, dir, as.name);
		if (full) return [409, { ...full }];
		if (typing || !id) folders.free(id); // what is only typed is no session yet; without an id nobody can tell when it joins
		const waits = queued(id, prompt, typing);
		const r = await pageStart(b?.id, sessionId => launch(dir, undefined, { ...as, prompt: waits ? undefined : prompt, model, ...(sessionId ? { sessionId } : {}) }));
		if (r.error) { warm.gone(id); folders.free(id); return [r.status, { error: r.error }]; }
		return [r.status, { started: true, path: dir, ...(id ? { id } : {}) }];
	};
}
