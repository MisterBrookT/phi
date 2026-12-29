// state: the one system-wide event log (brook 11-06; envelope agreed with news-infra, mlkit/events.py is the Python twin).
// Path: $STATE_EVENTS (default ~/.phi/state/events on the Mac, ~/.cache/mlkit/events elsewhere, as in mlkit)/<kind>/<subject>.jsonl, append-only, one write per line.
// Line: {v:1, ts:<unix s>, id, host, kind, subject, part|null, event, source, ...fields}. Unknown = null, never 0.
// Readers skip partial tails, other versions and bad ts. No events = "untracked". Run events from DGX/A800 are mirrored
// into this tree by mk pull (news-infra); views read only here.
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join } from "node:path";

const V = 1;
// Same default as mlkit/events.py: the one readable tree is on the Mac; remotes write ~/.cache/mlkit/events and are mirrored here.
export const root = () => process.env.STATE_EVENTS || join(homedir(), process.platform === "darwin" ? ".phi/state/events" : ".cache/mlkit/events");

const EVENTS: Record<string, Set<string>> = {
	run: new Set(["queued", "blocked", "started", "progress", "heartbeat", "done", "failed", "stalled", "gpu", "spend"]),
	session: new Set(["started", "model", "busy", "idle", "waiting", "reload", "asleep", "ended", "heartbeat", "status", "did", "account", "turn", "rest", "tool"]),
	loop: new Set(["created", "status", "note", "line"]),
	account: new Set(["usage", "limited", "cooled", "disabled", "outcome"]),
	watchdog: new Set(["alert", "cleared"]),
};
/** Seconds without events before a view says "stale since", per kind. */
const STALE_S: Record<string, number> = { run: 600, session: 900 };

export interface Event { v: 1; ts: number; id: string; host: string; kind: string; subject: string; part: string | null; event: string; source: string; [k: string]: unknown }

export const one = (x: string) => { if (!x || x === "." || x === ".." || /[\/\\]/.test(x)) throw new Error("kind/subject must be one path component"); return x; };
export const pathOf = (kind: string, subject: string, r = root()) => join(r, one(kind), `${one(subject)}.jsonl`);

export function emit(kind: string, subject: string, event: string, o: { part?: string | null; source?: string; ts?: number; root?: string; fields?: Record<string, unknown> } = {}): Event {
	if (!EVENTS[kind]?.has(event)) throw new Error(`unknown event ${event} for kind ${kind}`);
	const ts = o.ts ?? Date.now() / 1000, host = hostname().split(".")[0];
	const row: Event = { ...(o.fields ?? {}), v: V, ts, id: `${host}-${Math.round(ts * 1000)}-${randomBytes(3).toString("hex")}`, host, kind, subject, part: o.part ?? null, event, source: o.source ?? "phi" };
	const p = pathOf(kind, subject, o.root);
	mkdirSync(dirname(p), { recursive: true });
	appendFileSync(p, JSON.stringify(row) + "\n"); // one write per line: readers tolerate a torn tail
	return row;
}

/** Write a mirror event for a store that is still the record: never throws, and skipped under node:test unless the
 * test set its own STATE_EVENTS (tests must never write the real log). */
export function mirror(kind: string, subject: string, event: string, fields: Record<string, unknown>, source: string): void {
	if (process.env.NODE_TEST_CONTEXT && !process.env.STATE_EVENTS) return;
	try { emit(kind, String(subject || "unknown").replace(/[\/\\]/g, "_"), event, { source, fields }); } catch { /* the old store is the record */ }
}

export function read(kind: string, subject: string, r = root()): Event[] {
	const p = pathOf(kind, subject, r);
	if (!existsSync(p)) return [];
	const out: Event[] = [];
	for (const l of readFileSync(p, "utf8").split("\n")) {
		let e: any; try { e = JSON.parse(l); } catch { continue; }
		if (e && e.v === V && typeof e.ts === "number" && Number.isFinite(e.ts)) out.push(e);
	}
	return out.sort((a, b) => a.ts - b.ts);
}

export function subjects(kind: string, r = root()): string[] {
	const d = join(r, one(kind));
	return existsSync(d) ? readdirSync(d).filter(f => f.endsWith(".jsonl")).map(f => f.slice(0, -6)).sort() : [];
}

export interface SessionState { status: "untracked" | "busy" | "idle" | "waiting" | "ended" | "stale"; model: string | null; provider: string | null; name: string | null; cwd: string | null; started: number | null; lastTs: number | null }

/** Fold one session's events. Busy/idle/waiting with no event for STALE_S.session is "stale" (the process may be gone). */
export function sessionState(rows: Event[], now = Date.now() / 1000): SessionState {
	const s: SessionState = { status: "untracked", model: null, provider: null, name: null, cwd: null, started: null, lastTs: null };
	for (const e of rows) {
		s.lastTs = e.ts;
		for (const k of ["model", "provider", "name", "cwd"] as const) if (typeof e[k] === "string") s[k] = e[k] as string;
		if (e.event === "started") { s.started = e.ts; s.status = "idle"; }
		else if (e.event === "busy" || e.event === "idle" || e.event === "waiting" || e.event === "ended") s.status = e.event;
		else if (s.status === "untracked") s.status = "idle";
	}
	if (s.status !== "ended" && s.status !== "untracked" && s.lastTs !== null && now - s.lastTs > STALE_S.session) s.status = "stale";
	return s;
}

export const sessions = (r = root(), now?: number) => Object.fromEntries(subjects("session", r).map(id => [id, sessionState(read("session", id, r), now)]));

export interface LoopState { status: string | null; line: string | null; title: string | null; created: number | null; lastTs: number | null }
/** A loop's last status/line/title. Unknown stays null; no events = status "untracked". */
export function loopState(rows: Event[]): LoopState {
	const s: LoopState = { status: rows.length ? null : "untracked", line: null, title: null, created: null, lastTs: null };
	for (const e of rows) {
		s.lastTs = e.ts;
		if (e.event === "created") s.created = e.ts;
		for (const k of ["status", "line", "title"] as const) if (typeof e[k] === "string") s[k] = e[k] as string;
	}
	return s;
}

export interface AccountState { left: number | null; resetsAt: string | null; coolUntil: string | null; usageTs: number | null; lastTs: number | null }
export function accountState(rows: Event[]): AccountState {
	const s: AccountState = { left: null, resetsAt: null, coolUntil: null, usageTs: null, lastTs: null };
	for (const e of rows) {
		s.lastTs = e.ts;
		if (e.event === "usage") { s.usageTs = e.ts; s.left = typeof e.left === "number" ? e.left : null; s.resetsAt = typeof e.resetsAt === "string" ? e.resetsAt : null; }
		else if (e.event === "limited" && typeof e.coolUntil === "string") s.coolUntil = e.coolUntil;
	}
	return s;
}
export const loops = (r = root()) => Object.fromEntries(subjects("loop", r).map(id => [id, loopState(read("loop", id, r))]));
export const accounts = (r = root()) => Object.fromEntries(subjects("account", r).map(id => [id, accountState(read("account", id, r))]));

/** When the DGX mirror last ran (run/.mirrored, epoch seconds), or null when it never has. */
function mirroredAt(r = root()): number | null {
	try { const n = Number(readFileSync(join(r, "run", ".mirrored"), "utf8").trim()); return Number.isFinite(n) && n > 0 ? n : null; } catch { return null; }
}

type RunStatus = "untracked" | "queued" | "blocked" | "running" | "done" | "failed" | "stalled" | "stale";
interface PartState { status: RunStatus; done: number | null; total: number | null; host: string | null; lastTs: number | null; ageS: number | null; live: boolean }
export interface RunState { status: RunStatus | "active"; parts: Record<string, PartState>; lastTs: number | null; ageS: number | null; mirrorAgeS: number | null }

const STATUS_EVENTS = new Set(["queued", "blocked", "started", "done", "failed", "stalled", "progress", "heartbeat"]);
/** One part (block) of a run. Parts with only retrofit (reconstructed) events never heartbeat: a running one is "untracked", not stalled. */
function partState(rows: Event[], now: number, mirrorAgeS: number | null): PartState {
	const s: PartState = { status: "untracked", done: null, total: null, host: null, lastTs: null, ageS: null, live: rows.some(e => e.source !== "retrofit") };
	for (const e of rows) {
		s.lastTs = e.ts;
		if (typeof e.host === "string") s.host = e.host;
		if (typeof e.done === "number") s.done = e.done;
		if (typeof e.total === "number") s.total = e.total;
		if (e.event === "started") s.status = "running";
		else if (e.event === "queued" || e.event === "blocked" || e.event === "done" || e.event === "failed" || e.event === "stalled") s.status = e.event;
		else if ((e.event === "progress" || e.event === "heartbeat") && (s.status === "untracked" || s.status === "stalled")) s.status = "running";
	}
	if (s.lastTs !== null) s.ageS = Math.max(0, Math.round(now - s.lastTs));
	if ((s.status === "running" || s.status === "stalled") && !s.live) s.status = "untracked";
	else if (s.status === "running" && s.ageS !== null && s.ageS > STALE_S.run) s.status = mirrorAgeS === null || mirrorAgeS > STALE_S.run ? "stale" : "stalled";
	return s;
}

/** A run folded per part (news-infra 11-06). Run status: all status-bearing parts done -> done; any failed and none open -> failed;
 *  otherwise active. Parts with only spend/gpu events carry no status and are left out. */
function runState(rows: Event[], o: { now?: number; mirrored?: number | null } = {}): RunState {
	const now = o.now ?? Date.now() / 1000, mirrored = o.mirrored ?? null;
	const mirrorAgeS = mirrored === null ? null : Math.max(0, Math.round(now - mirrored));
	const by = new Map<string, Event[]>();
	for (const e of rows) { const k = e.part ?? ""; by.set(k, [...(by.get(k) ?? []), e]); }
	const parts: Record<string, PartState> = {};
	for (const [k, rs] of by) if (rs.some(e => STATUS_EVENTS.has(e.event))) parts[k] = partState(rs, now, mirrorAgeS);
	const st = Object.values(parts).map(p => p.status);
	const lastTs = rows.length ? Math.max(...rows.map(e => e.ts)) : null;
	const status: RunState["status"] = !st.length ? "untracked" : st.every(x => x === "done") ? "done" : st.every(x => x === "done" || x === "failed") ? "failed" : "active";
	return { status, parts, lastTs, ageS: lastTs === null ? null : Math.max(0, Math.round(now - lastTs)), mirrorAgeS };
}
export const runs = (r = root(), now?: number) => { const m = mirroredAt(r); return Object.fromEntries(subjects("run", r).map(id => [id, runState(read("run", id, r), { now, mirrored: m })])); };
