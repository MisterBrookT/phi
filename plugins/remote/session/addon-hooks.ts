// What an add-on asks someone to do for it (its docs/interface.md, "Session hooks"): start, wake or end a session, or reach the
// workflows. phi's server does it, so its limit per folder and its list of stopped sessions hold here too. `answer(promise)` takes
// the job: from then on the add-on does nothing itself, also when it fails, and shows the error's text as it is. It is called before
// any work, since someone else may have the job. Restart is left to the add-on. Tests: tests/remote/session/addon-hooks.test.mjs.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { claimStart, dropClaim } from "../../core/start-claim.ts";
import { sessionRoutes } from "../api/session-routes.ts";

type Request = (path: string, init?: RequestInit) => Promise<Response>;
type Fields = Record<string, unknown>;
interface Said { status: number; body: unknown }
const TIMEOUT_MS = 20_000;
const ID = /^[\w-]{1,100}$/;

const idOf = (d: Fields): string => {
	if (typeof d.id !== "string" || !ID.test(d.id)) throw new Error("not a session id");
	return d.id;
};
const why = (r: Said) => (r.body as { error?: string } | undefined)?.error ?? `phi's server refused it (${r.status})`;

export function registerAddonHooks(pi: Pick<ExtensionAPI, "events">, request: Request): void {
	const ask = async (path: string, body?: unknown): Promise<Said> => {
		const r = await request(path, { signal: AbortSignal.timeout(TIMEOUT_MS), ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }) });
		return { status: r.status, body: await r.json().catch(() => undefined) };
	};
	const must = async (path: string, body: unknown): Promise<void> => {
		const r = await ask(path, body);
		if (r.status >= 300) throw new Error(why(r));
	};
	const start = async (d: Fields): Promise<void> => {
		const id = idOf(d);
		if (!claimStart(id)) throw new Error("this session is already starting");
		const { cwd, name, tmuxName, prompt, parent, role } = d;
		const send = () => ask("/api/launch", { id, path: cwd, name, tmuxName, prompt, parent, role });
		let r: Said;
		// Asked again after a lost answer: the server starts one session per id. Still none: it may have started, so the claim stays.
		try { r = await send().catch(send); }
		catch (e) { throw new Error(`phi's server did not answer (${(e as Error).message}). Look at the session list before you try again: the session may have started.`); }
		if (r.status >= 300) { dropClaim(id); throw new Error(why(r)); }
	};
	const workflows = (d: Fields): Promise<Said> => {
		if (typeof d.path !== "string" || !/^\/api\/agents\/[\w./%-]+$/.test(d.path) || /(^|\/)\.\.?(\/|$)/.test(d.path)) throw new Error("not a workflow request");
		return ask(d.path, d.body);
	};
	const jobs: Record<string, (d: Fields) => Promise<unknown>> = {
		"pix:session:start": start,
		"pix:session:wake": async d => must("/api/resume", { id: idOf(d) }), // takes the start claim itself (core/launch.ts)
		"pix:session:end": async d => must(`/api/sessions${sessionRoutes.action[1].replace(":id", idOf(d))}`, { action: "close" }),
		"pix:workflows:request": async d => workflows(d),
	};
	for (const [name, run] of Object.entries(jobs)) pi.events.on(name, data => {
		const d = data as Fields & { answer?: (p: Promise<unknown>) => unknown } | undefined;
		if (typeof d?.answer !== "function") return;
		let go!: (mine: boolean) => void;
		const mine = new Promise<boolean>(ok => { go = ok; });
		go(d.answer(mine.then(ok => ok ? run(d) : undefined)) !== false);
	});
}
