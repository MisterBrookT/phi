import { matchPageRoute } from "../api/session-routes.ts";
// brook 12-13 (phi-personal docs/agents.md "Two tiers, the board, the sidebar", step 5): the board's data, the one source
// of truth the sidebar and the inspector's Board tab show. GET /api/groups answers it, the `groups` event sends it again
// whenever it changes, POST /api/groups/parent {session, parent} sets a session's parent (phi.db kv "session-parents",
// so it survives hub restarts; it wins over the parent a session's snapshot names).
//   sessions: every live session: role (PHI_AGENT), busy/waiting, its question, the run it works for (PHI_RUN). No todo
//             (brook 12-14: todo counts on sidebar rows were "so ugly"; the todo bar and the inspector show it).
//   groups:   a meta session, or any session other sessions name as parent, with those sessions (subagents excluded).
//   runs:     workflow runs from ~/.phi/runs/<id>.jsonl (phi-personal plugins/agents/engine.ts RunEvent lines), folded here.
//   needs:    what waits on brook: a session's question, a run's `ask` state, a failed run.
//   spaces:   brook 12-18 (Otty's Spaces): named sets of sessions brook makes; the sidebar switches between them. A session is
//             in at most one (its `space`). POST /api/groups/space {session, space} moves it ("" = no space); {from, to}
//             renames one. phi.db kv "session-spaces" (session id -> name); a reloaded id keeps its space (relinkParents).
// A session with no session file gets a new id on every /reload (same process); its links move to the new id (relinkParents).
// (/api/board and the `board` event are phi-personal's whiteboard, hence the name.)
import { execFileSync } from "node:child_process";
import { realpathSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { phiHome } from "../../core/phi-home.ts";
import { kvGet, kvSet, logAdd } from "../../core/phidb.ts";
import { quietly } from "../../core/stale.ts";
import type { HubPlugin, HubLiveSession, HubStoppedSession } from "../../core/hub-plugin.ts";

export interface BoardSession {
	id: string; name: string; cwd: string; kind: "session" | "subagent"; role?: string; parent?: string; busy: boolean; waiting: number;
	asks?: string; run?: string; space?: string; repo?: string; area?: string; workers?: number;
	/** brook 12-19 (hub-stability): its Pi is alive but quiet (a stall, a hub restart): kept in place, drawn dim. A stale
	 * parent keeps its children; only a gone parent (its pid dead, it quit) orphans them. */
	stale?: true;
}
export interface BoardRun {
	id: string; name: string; goal: string; status: string; at: string; label: string; round?: number; max?: number;
	slots: { queued: number; running: number; ok: number; failed: number }; asks: boolean; session?: string; agents: string[]; time: number;
}
export interface Board { /** Not live: drawn grey with a way back (stopped.ts). */ stopped?: HubStoppedSession[]; sessions: BoardSession[]; labels: Record<string, string>; groups: { id: string; members: string[] }[]; runs: BoardRun[]; needs: { session?: string; run?: string; text: string }[]; spaces: { name: string; members: string[] }[] }

const ID = /^[\w-]{1,100}$/;
const str = (v: unknown, n: number) => typeof v === "string" && v ? v.slice(0, n) : undefined;

/** A run log line as read here: engine.ts RunEvent, loosely (a line from a newer writer may carry more). */
interface Ev { type?: string; hub?: string; parent?: string; id?: string; name?: string; goal?: string; session?: string; time?: number; state?: string; edge?: string; items?: unknown[]; keep?: number[]; slot?: number; token?: string; retry?: boolean; status?: string; workflow?: { start?: string; states?: Record<string, Edges> } }
type Target = { maxRounds?: number } | string | undefined;
interface Edges { next?: Target; catch?: Target; choose?: Target[]; options?: Record<string, Target> }
/** The highest `maxRounds` on any edge of a workflow (0 = no loop, so no round counter). */
function maxRoundsOf(workflow: Ev["workflow"]): number {
	const targets = Object.values(workflow?.states ?? {}).flatMap(s => [s?.next, s?.catch, ...(s?.choose ?? []), ...Object.values(s?.options ?? {})]);
	return Math.max(0, ...targets.map(t => typeof t === "object" ? Number(t.maxRounds) || 0 : 0));
}
type Fold = { r: BoardRun; slots: string[]; tokens: Map<string, number>; agents: Set<string> };
const steps: Record<string, (f: Fold, e: Ev) => void> = {
	entered(f, e) {
		f.r.at = String(e.state); f.r.asks = false; f.slots.length = 0; f.tokens.clear();
		if (e.edge) f.r.round = (f.r.round ?? 1) + 1;
		const items = Array.isArray(e.items) ? e.items : [undefined], keep = new Set(e.keep ?? []);
		items.forEach((_: unknown, i: number) => f.slots.push(keep.has(i) ? "ok" : "queued"));
	},
	slot_started(f, e) { f.slots[Number(e.slot)] = "running"; f.tokens.set(String(e.token), Number(e.slot)); if (typeof e.session === "string") f.agents.add(e.session); },
	slot_ok(f, e) { const i = f.tokens.get(String(e.token)); if (i !== undefined) f.slots[i] = "ok"; },
	slot_error(f, e) { const i = f.tokens.get(String(e.token)); if (i !== undefined) f.slots[i] = e.retry ? "queued" : "failed"; },
	asked(f) { f.r.asks = true; },
	ended(f, e) { f.r.status = String(e.status); f.r.asks = false; },
};
function startRun(e: Ev): BoardRun {
	return { id: String(e.id), name: String(e.name ?? "run"), goal: String(e.goal ?? "").slice(0, 300), status: "running", at: String(e.workflow?.start ?? ""), label: "",
		slots: { queued: 0, running: 0, ok: 0, failed: 0 }, asks: false, ...(str(e.session, 100) ? { session: str(e.session, 100) } : {}), agents: [], time: Number(e.time) || 0 };
}

/** The run store's own lines (phi-personal plugins/agents/store.ts, field `hub`): `run` names the starting session
 * (parent), `session` the pi session running a token. Engine events never carry these; they never move the state. */
function storeLines(events: Ev[], f: Fold): void {
	const owner = str(events.find(e => e?.hub === "run")?.parent, 100);
	if (!f.r.session && owner) f.r.session = owner;
	for (const e of events) if (e?.hub === "session" && typeof e.session === "string") f.agents.add(e.session);
}

/** One run log (engine RunEvents in order) -> what the board shows. A run whose log has no `started` is no run. */
export function foldRun(events: Ev[]): BoardRun | undefined {
	const start = events.find(e => e?.type === "started");
	if (!start) return undefined;
	const f: Fold = { r: startRun(start), slots: [], tokens: new Map(), agents: new Set() }, r = f.r, max = maxRoundsOf(start.workflow);
	storeLines(events, f);
	for (const e of events.slice(events.indexOf(start) + 1)) if (!e?.hub) { r.time = Number(e?.time) || r.time; steps[String(e?.type)]?.(f, e); }
	for (const s of f.slots) if (s in r.slots) r.slots[s as keyof BoardRun["slots"]]++;
	if (max) { r.round ??= 1; r.max = max; }
	r.agents = [...f.agents];
	r.label = r.status !== "running" ? `${r.name}: ${r.status}` : `${r.name}: ${r.at}${max ? ` ${r.round}/${max}` : ""}`;
	return r;
}

/** A run log's text -> events; a torn or bad line is skipped (the writer may be mid-append). */
const parseLines = (text: string): Ev[] => text.split("\n").flatMap(l => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });

/** Every run in `dir`, re-read only when a file changed. Ended runs stay an hour, so the Board tab still shows a result. */
export function runReader(dir: string) {
	const cache = new Map<string, { key: string; run?: BoardRun }>();
	return (now = Date.now()): BoardRun[] => {
		let files: string[] = [];
		try { files = readdirSync(dir).filter(f => f.endsWith(".jsonl")); } catch { return []; }
		const out: BoardRun[] = [];
		for (const f of files) {
			const p = join(dir, f);
			try {
				const st = statSync(p), key = `${st.mtimeMs}:${st.size}`;
				let c = cache.get(f);
				if (c?.key !== key) cache.set(f, c = { key, run: foldRun(parseLines(readFileSync(p, "utf8"))) });
				if (c.run && (c.run.status === "running" || now - c.run.time < 3_600_000)) out.push(c.run);
			} catch { /* removed meanwhile */ }
		}
		for (const f of cache.keys()) if (!files.includes(f)) cache.delete(f);
		return out.sort((a, b) => b.time - a.time).slice(0, 50);
	};
}

const gitRoots = new Map<string, string | undefined>();
function gitRoot(cwd: string): string | undefined {
	if (gitRoots.has(cwd)) return gitRoots.get(cwd);
	let root: string | undefined;
	try {
		const real = realpathSync(cwd), common = execFileSync("git", ["-C", real, "rev-parse", "--git-common-dir"], { encoding: "utf8" }).trim();
		root = realpathSync(dirname(common.startsWith("/") ? common : join(real, common)));
	} catch { root = undefined; }
	gitRoots.set(cwd, root); return root;
}

function boardSessionFields(s: HubLiveSession, parents: Record<string, string>, idOf: (id: string) => string) {
	const set = Object.hasOwn(parents, s.id) ? parents[s.id] : undefined, named = str(s.parent, 100);
	const parent = set === undefined ? named && idOf(named) : set || undefined, run = str(s.run, 100)?.split(":")[0], role = str(s.role, 40), asks = str(s.asks, 160), repo = gitRoot(s.cwd);
	return { parent: parent && parent !== s.id ? parent : undefined, run, role, asks, repo, area: repo ? basename(dirname(repo)) : undefined };
}

function boardSession(s: HubLiveSession, parents: Record<string, string>, idOf: (id: string) => string): BoardSession {
	const { parent, run, role, asks, repo, area } = boardSessionFields(s, parents, idOf);
	return { id: s.id, name: s.name, cwd: s.cwd, kind: run ? "subagent" : "session", ...(repo ? { repo } : {}), ...(area ? { area } : {}), ...(role ? { role } : {}), ...(parent ? { parent } : {}), busy: !!s.busy, waiting: Number(s.waiting) || 0,
		...(asks ? { asks } : {}), ...(run ? { run } : {}), ...((s as { stale?: boolean }).stale ? { stale: true as const } : {}) };
}

/** brook 12-21 (a dead session drawn as a phantom lead): a parent that is not live is dropped. */
const dropParent = ({ parent: _gone, ...s }: BoardSession): BoardSession => s;
const LEAD = new Set(["desk", "meta"]);
/** brook 12-21 ("phi-perf leads" drawn as its own group): only a desk or meta lead makes a group; a plain session's
 * children stay out of the groups and it carries their count (`workers`, the chat board's "+2 workers"). */
function boardGroups(sessions: BoardSession[], byId: Map<string, BoardSession>): Map<string, string[]> {
	const heads = new Map<string, string[]>();
	for (const s of sessions) if (LEAD.has(s.role ?? "") && !heads.has(s.id)) heads.set(s.id, []);
	for (const s of sessions) {
		const lead = s.kind === "session" && s.parent ? byId.get(s.parent) : undefined;
		if (!lead) continue;
		if (LEAD.has(lead.role ?? "")) heads.get(lead.id)!.push(s.id);
		else lead.workers = (lead.workers ?? 0) + 1;
	}
	return heads;
}
/** brook 12-20: a helper's task, by the pi session id it runs as (its parent's snapshot links them): the sidebar names an
 * unnamed worker row by it (core/js/07-side-model.ts sideName). A session brook named keeps its name. */
function helperLabels(live: HubLiveSession[]): Record<string, string> {
	const labels: Record<string, string> = {}, named = new Set(live.filter(x => x.named).map(x => x.id));
	for (const s of live) for (const h of s.helpers ?? []) if (h.session && h.task && !named.has(h.session)) labels[h.session] = h.task.slice(0, 120);
	return labels;
}

/** Live sessions + runs + the parents brook set -> the board. Pure. */
export function buildBoard(live: HubLiveSession[], runs: BoardRun[], parents: Record<string, string>, idOf: (id: string) => string = id => id, spaceOf: Record<string, string> = {}): Board {
	const liveIds = new Set(live.map(s => s.id));
	const sessions = live.map(s => boardSession(s, parents, idOf)).map(s => s.parent && !liveIds.has(s.parent) ? dropParent(s) : s).map(s => Object.hasOwn(spaceOf, s.id) && spaceOf[s.id] ? { ...s, space: spaceOf[s.id] } : s);
	const spaces = new Map<string, string[]>();
	for (const n of new Set(Object.values(spaceOf).filter(Boolean))) spaces.set(n, []);
	for (const s of sessions) if (s.space) spaces.get(s.space)!.push(s.id);
	const byId = new Map(sessions.map(s => [s.id, s]));
	const views = runs.map(r => {
		const agents = new Set(r.agents);
		for (const s of sessions) if (s.run === r.id) agents.add(s.id);
		const session = r.session ?? [...agents].map(a => byId.get(a)?.parent).find(Boolean);
		return { ...r, agents: [...agents], ...(session ? { session } : {}) };
	});
	const heads = boardGroups(sessions, byId);
	const needs = [
		...sessions.filter(s => s.asks).map(s => ({ session: s.id, text: s.asks! })),
		...views.filter(r => r.asks).map(r => ({ run: r.id, ...(r.session ? { session: r.session } : {}), text: `${r.label} asks` })),
		...views.filter(r => r.status === "failed").map(r => ({ run: r.id, ...(r.session ? { session: r.session } : {}), text: `${r.name} failed` })),
	];
	return { sessions, labels: helperLabels(live), groups: [...heads].map(([id, members]) => ({ id, members })), runs: views, needs, spaces: [...spaces].map(([name, members]) => ({ name, members })) };
}

/** A session the hub saw: its process and where it runs, when it first and last was live, and the id it became. */
export interface Seen { pid?: number; name: string; cwd: string; first: number; last: number; movedTo?: string }
const RELINK_MS = 3_600_000;
const recent = (k: Seen, now: number) => !k.movedTo && now - k.last < RELINK_MS;
/** The live session an old id became, or undefined: a new id in its pid, else (it is gone) the one new-enough live session
 * with its name and cwd that first showed up no earlier than the old one was last live (a sibling running beside it is
 * not its reload: brook 12-15 audit, a child that exited re-parented its parent to itself). */
function successor(old: string, o: Seen, known: Record<string, Seen>, live: HubLiveSession[], seen: Record<string, Seen>): HubLiveSession | undefined {
	const byPid = o.pid ? live.find(s => s.id !== old && !known[s.id] && s.pid === o.pid) : undefined;
	if (byPid || live.some(s => s.id === old)) return byPid;
	const byName = live.filter(s => s.id !== old && !known[s.id]?.movedTo && s.name === o.name && s.cwd === o.cwd && seen[s.id].first >= o.last);
	return byName.length === 1 ? byName[0] : undefined;
}
/** Every id seen in the last day, the live ones stamped now. */
function seenNow(known: Record<string, Seen>, live: HubLiveSession[], now: number): Record<string, Seen> {
	const seen = Object.fromEntries(Object.entries(known).filter(([, k]) => now - k.last < RELINK_MS * 24));
	for (const s of live) if (!known[s.id]?.movedTo) seen[s.id] = { ...(s.pid ? { pid: s.pid } : {}), name: s.name, cwd: s.cwd, first: known[s.id]?.first ?? now, last: now };
	return seen;
}
/** brook 12-14: a session started without a session file (`otty tab new ... pi --name tools`) gets a new id on every
 * /reload, which orphaned its children (phi, hub, phi-ext named a dead id). A new id is the old session when it runs in the
 * same pid, or (the old id gone) when it is the one live session with the old one's name and cwd that appeared after it.
 * Then the old id's links move: its own parent (brook's) and every parent brook set to it; the old id keeps `movedTo`, so a
 * child whose snapshot still names the old id (its PI_SESSION_ID) sits under the new one (currentId).
 * Only an id live in the last hour can move, so a pid reused after a reboot never matches. Pure. */
export function relinkParents(known: Record<string, Seen>, live: HubLiveSession[], parents: Record<string, string>, now = Date.now(), times: Record<string, number> = {}): { known: Record<string, Seen>; parents: Record<string, string>; moved: [string, string][] } {
	const seen = seenNow(known, live, now), out = { ...parents }, moved: [string, string][] = [];
	const taken = new Set(Object.values(seen).map(k => k.movedTo).filter(Boolean)); // a session continues at most one old id
	for (const [old, o] of Object.entries(known)) {
		const to = recent(o, now) ? successor(old, o, known, live, seen) : undefined;
		if (!to || taken.has(to.id)) continue;
		taken.add(to.id);
		if (Object.hasOwn(out, old)) {
			// A drag after re-register is newer than the old id's link.
			if ((times[old] ?? 0) >= (times[to.id] ?? 0)) out[to.id] = out[old];
			times[to.id] = times[old] ?? times[to.id] ?? 0;
			delete out[old];
		}
		for (const [k, v] of Object.entries(out)) if (v === old) out[k] = to.id;
		seen[old] = { ...o, movedTo: to.id };
		moved.push([old, to.id]);
	}
	const keep = Object.entries(seen).sort((a, b) => b[1].last - a[1].last).slice(0, 300);
	return { known: Object.fromEntries(keep), parents: out, moved };
}
/** Where an id went after its reloads (old -> ... -> live id), from the seen sessions. */
export const currentId = (known: Record<string, Seen>, id: string) => { for (let n = 0; known[id]?.movedTo && n < 50; n++) id = known[id].movedTo!; return id; };

/** Would `session` under `parent` make a loop? */
function loops(session: string, parent: string, parentOf: (id: string) => string | undefined) {
	for (let p: string | undefined = parent, n = 0; p && n < 100; p = parentOf(p), n++) if (p === session) return true;
	return false;
}

export const groupsRelayAllowed = (path: string, method: string) => (path === "/api/groups" && method === "GET") || ((path === "/api/groups/parent" || path === "/api/groups/space") && method === "POST");
const SPACE = /^[^\n\r]{1,40}$/;
/** A space move or rename on the stored map -> the new map, or an error. Pure. */
export function setSpace(all: Record<string, string>, b: { session?: unknown; space?: unknown; from?: unknown; to?: unknown }): Record<string, string> | string {
	const out = { ...all };
	if (typeof b.from === "string" && typeof b.to === "string") {
		const to = b.to.trim();
		if (!SPACE.test(to)) return "to: a name, 1-40 characters";
		for (const [k, v] of Object.entries(out)) if (v === b.from) out[k] = to;
		return out;
	}
	const space = typeof b.space === "string" ? b.space.trim() : undefined;
	if (typeof b.session !== "string" || !ID.test(b.session) || space === undefined || (space && !SPACE.test(space))) return "session: a session id, space: a name (\"\" = none)";
	if (space) out[b.session] = space; else delete out[b.session];
	return out;
}

export const groupsHub = (o: { runsDir?: string; phiHome?: string; tickMs?: number } = {}): HubPlugin => ctx => {
	const runs = runReader(o.runsDir ?? join(o.phiHome ?? phiHome(), "runs"));
	const parents = (): Record<string, string> => { try { return kvGet<Record<string, string>>("session-parents", {}, o.phiHome) ?? {}; } catch { return {}; } };
	const parentTimes = (): Record<string, number> => { try { return kvGet<Record<string, number>>("session-parent-times", {}, o.phiHome) ?? {}; } catch { return {}; } };
	const logParent = (who: string, session: string, old: string | undefined, next: string | undefined) => {
		if (old === next) return;
		logAdd("session-parent", { who, session, old: old ?? "(none)", next: next ?? "(none)" }, Date.now(), o.phiHome);
	};
	// The sessions seen live (kv "session-seen", so a hub restart still knows the old ids), for relinkParents.
	let known: Record<string, Seen> = (() => { try { return kvGet<Record<string, Seen>>("session-seen", {}, o.phiHome) ?? {}; } catch { return {}; } })(), saved = "", savedAt = 0;
	const spaces = (): Record<string, string> => { try { return kvGet<Record<string, string>>("session-spaces", {}, o.phiHome) ?? {}; } catch { return {}; } };
	const board = (): Board => {
		const b = buildBoard(ctx.liveSessions(), runs(), parents(), id => currentId(known, id), spaces()), p = parents();
		const stopped = (ctx.stoppedSessions?.() ?? []).map(({ id, name, cwd, parent, role, stopped, starting, error }) => ({ id, name, cwd, parent: Object.hasOwn(p, id) ? p[id] : parent, role, stopped, starting, error }));
		return stopped.length ? { ...b, stopped } : b;
	};
	const relink = () => {
		const before = parents(), times = parentTimes();
		const r = relinkParents(known, ctx.liveSessions(), before, Date.now(), times);
		known = r.known;
		if (r.moved.length) {
			for (const [from, to] of r.moved) logParent("relink", ctx.liveSessions().find(s => s.id === to)?.name ?? to, before[from], r.parents[to]);
			kvSet("session-parents", r.parents, o.phiHome);
			kvSet("session-parent-times", Object.fromEntries(Object.entries(times).filter(([id]) => Object.hasOwn(r.parents, id))), o.phiHome);
			const sp = spaces();
			for (const [from, to] of r.moved) if (sp[from]) { sp[to] ??= sp[from]; delete sp[from]; }
			kvSet("session-spaces", sp, o.phiHome);
		}
		// Written when the set of ids or a move changes, else once a minute (the last-live times).
		const key = Object.entries(known).map(([id, k]) => id + (k.movedTo ?? "")).sort().join(",");
		if (key !== saved || Date.now() - savedAt > 60_000) { saved = key; savedAt = Date.now(); kvSet("session-seen", known, o.phiHome); }
	};
	let last = "";
	const check = () => { relink(); const b = board(), j = JSON.stringify(b); if (j !== last) { last = j; ctx.publish("groups", b); } return b; };
	type ParentBody = { session?: unknown; parent?: unknown; caller?: unknown };
	const validParentBody = (b: ParentBody) => {
		const session = typeof b.session === "string" ? b.session : "", parent = typeof b.parent === "string" ? b.parent : "";
		return ID.test(session) && (parent === "" || ID.test(parent));
	};
	const setParent = async (getBody: () => Promise<ParentBody>) => {
		const b = await getBody(), caller = typeof b.caller === "string" && b.caller.length <= 100 ? b.caller : "unknown";
		if (!validParentBody(b)) return { status: 400, body: { error: "session and parent: session ids" } };
		const session = b.session as string, parent = (b.parent ?? "") as string;
		const all = parents(), now = board(), parentOf = (id: string) => id === session ? parent : now.sessions.find(s => s.id === id)?.parent ?? all[id];
		if (parent === session || (parent && loops(session, parent, parentOf))) return { status: 400, body: { error: "a session cannot be its own parent" } };
		const old = all[session]; all[session] = parent;
		const times = parentTimes(); times[session] = Date.now();
		logParent(`POST:${caller}`, now.sessions.find(s => s.id === session)?.name ?? session, old, parent || undefined);
		kvSet("session-parents", all, o.phiHome); kvSet("session-parent-times", times, o.phiHome);
		return { status: 200, body: check() };
	};
	const timer = setInterval(quietly(check), o.tickMs ?? 1000);
	timer.unref?.();
	return {
		initial: () => { relink(); return [["groups", board()]]; },
		close: () => clearInterval(timer),
		route(method, path, body) {
			// Relink first: a session that just came back under a new id (a /reload) keeps its children in this answer too.
			if (matchPageRoute("getGroups", method, path)) { relink(); return { status: 200, body: board() }; }
			if (matchPageRoute("postGroupsSpace", method, path)) return (async () => {
				const r = setSpace(spaces(), (await body()) ?? {});
				if (typeof r === "string") return { status: 400, body: { error: r } };
				kvSet("session-spaces", r, o.phiHome);
				return { status: 200, body: check() };
			})();
			if (!matchPageRoute("postGroupsParent", method, path)) return undefined;
			return setParent(body);
		},
	};
};
