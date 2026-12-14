// Migration step 2 (docs/architecture-map.md): does each view of the event log agree with the old file it will replace?
// Pure compares plus one runner. Only subjects that have events are compared (older ones predate the mirror and are
// counted as "untracked"); a reader switches to the log only after 7 clean days.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { kvGet } from "../plugins/core/phidb.ts";
import { accountState, emit, loopState, mirror, read, root, subjects } from "./index.ts";

interface Mismatch { subject: string; field: string; file: unknown; log: unknown }
export interface Parity { store: string; compared: number; untracked: number; mismatches: Mismatch[] }

const lastOf = (kind: string, subject: string, event: string, r: string) => read(kind, subject, r).filter(e => e.event === event).at(-1);

/** inbox.jsonl (folded by id, last write wins) vs loop events: status, line, title. */
export function loopsParity(inboxText: string, r = root()): Parity {
	const items = new Map<string, any>();
	for (const l of inboxText.split("\n")) { try { const it = JSON.parse(l); if (it?.id) items.set(it.id, { ...items.get(it.id), ...it }); } catch { /* torn line */ } }
	const have = new Set(subjects("loop", r)), out: Parity = { store: "inbox.jsonl", compared: 0, untracked: 0, mismatches: [] };
	for (const [id, it] of items) {
		if (it.title === undefined) continue;
		const rows = have.has(id) ? read("loop", id, r) : [];
		// Only a loop whose status the log knows (created, a status change or the seed) can be compared.
		if (!rows.some(e => typeof e.status === "string")) { out.untracked++; continue; }
		out.compared++;
		const s = loopState(rows);
		const lineKnown = rows.some(e => e.line !== undefined); // a loop made before the mirror: its line is unknown to the log, not different
		for (const k of ["status", "line"] as const) {
			if (k === "line" && !lineKnown) continue;
			const f = it[k] || null;
			if (f !== (s[k] || null)) out.mismatches.push({ subject: id, field: k, file: f, log: s[k] });
		}
	}
	return out;
}

/** One-time seed: loops that existed before the mirror get one "status" snapshot (status, line, title), so the log
 * holds their current state. Append only and idempotent (skips loops whose status the log already knows). */
export function seedLoops(inboxText: string, r = root()): string[] {
	const items = new Map<string, any>(), out: string[] = [];
	for (const l of inboxText.split("\n")) { try { const it = JSON.parse(l); if (it?.id) items.set(it.id, { ...items.get(it.id), ...it }); } catch { /* torn line */ } }
	for (const [id, it] of items) {
		if (it.title === undefined || typeof it.status !== "string" || /[\/\\]/.test(id)) continue;
		if (read("loop", id, r).some(e => typeof e.status === "string")) continue;
		emit("loop", id, "status", { source: "seed", root: r, fields: { status: it.status, ...(it.line ? { line: it.line } : {}), title: it.title } });
		out.push(id);
	}
	return out;
}

/** kv session-accounts vs the last session.account event (claude keys plain, others "<provider>:<session>"). */
export function sessionAccountsParity(file: Record<string, any>, r = root()): Parity {
	const out: Parity = { store: "session-accounts.json", compared: 0, untracked: 0, mismatches: [] };
	for (const [key, v] of Object.entries(file)) {
		const m = key.match(/^(codex):(.*)$/), provider = m ? m[1] : "claude", id = m ? m[2]! : key;
		const e = read("session", id.replace(/[\/\\]/g, "_"), r).filter(x => x.event === "account" && x.provider === provider).at(-1);
		if (!e) { out.untracked++; continue; }
		out.compared++;
		for (const k of ["active"] as const) if ((v[k] ?? null) !== (e[k] ?? null)) out.mismatches.push({ subject: key, field: k, file: v[k] ?? null, log: e[k] ?? null });
	}
	return out;
}

/** kv accounts-usage vs account events: % left. A reading newer than the log's last one is "pending" (mirrored next tick), not a mismatch. */
export function accountsParity(file: Record<string, any>, r = root()): Parity {
	const out: Parity = { store: "accounts-usage.json", compared: 0, untracked: 0, mismatches: [] };
	for (const [id, u] of Object.entries(file)) {
		if (id.startsWith("_") || typeof u?.left !== "number") continue;
		const rows = read("account", id.replace(/[\/\\]/g, "_"), r);
		if (!rows.some(e => e.event === "usage")) { out.untracked++; continue; }
		const s = accountState(rows);
		if (typeof u.checkedAt === "number" && s.usageTs !== null && u.checkedAt > s.usageTs * 1000 + 5000) { out.untracked++; continue; }
		out.compared++;
		if (u.left !== s.left) out.mismatches.push({ subject: id, field: "left", file: u.left, log: s.left });
	}
	return out;
}

/** kv accounts-health vs the last account.outcome event: status and reason. */
export function outcomesParity(file: Record<string, any>, r = root()): Parity {
	const out: Parity = { store: "accounts-health.json", compared: 0, untracked: 0, mismatches: [] };
	for (const [id, o] of Object.entries(file)) {
		const e = lastOf("account", id.replace(/[\/\\]/g, "_"), "outcome", r);
		if (!e) { out.untracked++; continue; }
		out.compared++;
		for (const k of ["status", "reason"] as const) if (o[k] !== e[k]) out.mismatches.push({ subject: id, field: k, file: o[k], log: e[k] });
	}
	return out;
}

/** usage-turns.jsonl vs session.turn events since the mirror started: same count and tokens per session. */
export function turnsParity(text: string, sessionIds: Record<string, string>, since: number, r = root()): Parity {
	const out: Parity = { store: "usage-turns.jsonl", compared: 0, untracked: 0, mismatches: [] };
	const fileBy = new Map<string, { n: number; total: number }>();
	// Per session, compare only from its first logged turn (a session that started mirroring mid-window is not a mismatch).
	const firstTurn = new Map<string, number>();
	const first = (id: string) => { if (!firstTurn.has(id)) firstTurn.set(id, read("session", id.replace(/[\/\\]/g, "_"), r).find(e => e.event === "turn" && e.ts >= since)?.ts ?? Infinity); return firstTurn.get(id)!; };
	for (const l of text.split("\n")) {
		let t: any; try { t = JSON.parse(l); } catch { continue; }
		if (!t?.at || Date.parse(t.at) < since * 1000) continue;
		if (Date.parse(t.at) < first(sessionIds[t.session] ?? t.session) * 1000 - 2000 && first(sessionIds[t.session] ?? t.session) !== Infinity) continue;
		const k = sessionIds[t.session] ?? t.session, c = fileBy.get(k) ?? { n: 0, total: 0 };
		c.n++; c.total += t.total ?? 0; fileBy.set(k, c);
	}
	for (const [id, f] of fileBy) {
		const rows = read("session", id.replace(/[\/\\]/g, "_"), r).filter(e => e.event === "turn" && e.ts >= since && e.ts < Date.now() / 1000 - 60);
		if (!rows.length) { out.untracked++; continue; }
		out.compared++;
		const total = rows.reduce((a, e) => a + (Number(e.total) || 0), 0);
		if (rows.length !== f.n) out.mismatches.push({ subject: id, field: "turns", file: f.n, log: rows.length });
		if (total !== f.total) out.mismatches.push({ subject: id, field: "total", file: f.total, log: total });
	}
	return out;
}

/** Run every check against the real files; each store with mismatches becomes one watchdog alert (else "cleared"). */
export function runParity(o: { phi?: string; proactive?: string; root?: string; since?: number; write?: boolean } = {}): Parity[] {
	const phi = o.phi ?? process.env.PHI_HOME ?? join(homedir(), ".phi"), pro = o.proactive ?? process.env.PHI_PROACTIVE_DIR ?? join(phi, "proactive"), r = o.root ?? root();
	const txt = (p: string) => existsSync(p) ? readFileSync(p, "utf8") : "";
	// Session names in usage-turns.jsonl map to ids through status.json and the session events' started names.
	const names: Record<string, string> = {};
	for (const id of subjects("session", r)) { const s = read("session", id, r).find(e => e.event === "started"); if (typeof s?.name === "string") names[s.name] = id; }
	const res = [
		// brook 11-20: 4u loops live in foryou.db; inbox.jsonl is gone, so there is no loop file to compare.
		// brook 11-20: account records live in phi.db kv.
		sessionAccountsParity(kvGet("session-accounts", {}, phi), r),
		accountsParity(kvGet("accounts-usage", {}, phi), r),
		outcomesParity(kvGet("accounts-health", {}, phi), r),
		turnsParity(txt(join(phi, "usage-turns.jsonl")), names, o.since ?? Date.now() / 1000 - 86400, r),
	];
	if (o.write !== false) for (const p of res) mirror("watchdog", `parity-${p.store.replace(/\W+/g, "-")}`, p.mismatches.length ? "alert" : "cleared",
		{ store: p.store, compared: p.compared, untracked: p.untracked, mismatches: p.mismatches.length, sample: p.mismatches.slice(0, 5) }, "parity");
	return res;
}

/** Days in a row (newest back) with a "cleared" parity event and no alert, per store: the 7-day switch gate. */
export function cleanDays(store: string, r = root(), now = Date.now() / 1000): number {
	const rows = read("watchdog", `parity-${store.replace(/\W+/g, "-")}`, r);
	let n = 0;
	for (let d = 0; ; d++) {
		const lo = now - (d + 1) * 86400, hi = now - d * 86400, day = rows.filter(e => e.ts >= lo && e.ts < hi);
		if (!day.length || day.some(e => e.event === "alert")) return n;
		n++;
	}
}

function cli(argv = process.argv.slice(2)): void {
 if (argv[0] === "seed") {
	const pro = process.env.PHI_PROACTIVE_DIR ?? join(process.env.PHI_HOME ?? join(homedir(), ".phi"), "proactive");
	console.log(`seeded ${seedLoops(readFileSync(join(pro, "inbox.jsonl"), "utf8")).length} loops`);
} else {
	for (const p of runParity({ write: argv.includes("--record") }))
		console.log(`${p.store.padEnd(22)} compared ${String(p.compared).padStart(4)}  untracked ${String(p.untracked).padStart(4)}  mismatches ${p.mismatches.length}${p.mismatches.length ? "  e.g. " + JSON.stringify(p.mismatches.slice(0, 2)) : ""}  clean days ${cleanDays(p.store)}`);
}
}
if (import.meta.url === `file://${process.argv[1]}`) cli();
