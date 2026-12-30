// Where an agent's time went (brook 11-13: "can we add measurement for agents? including you. so that later it is
// more easy to diagnose"). Reads the session events only (state/index.ts): busy/idle, one `tool` line per tool call,
// one `turn` line per model answer, reload, started/ended. Never message text; a command is kept as a short label.
import { readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { one, read, root, subjects, type Event } from "./index.ts";

// ---- label: what a shell command does, in at most three words, never its arguments ----
/** Words that only set the scene; the command that does the work comes after them. */
const SCENE = new Set(["cd", "export", "set", "source", ".", "pushd", "popd", "true", ":", "unset", "umask", "ulimit", "sleep", "echo", "printf", "mkdir", "date"]);
const WRAP = new Set(["time", "nohup", "sudo", "command", "exec", "nice", "caffeinate", "stdbuf", "xargs"]);
/** Commands whose next word says what they do (npm run check, git commit). */
const SUB = new Set(["npm", "pnpm", "yarn", "npx", "git", "make", "swift", "cargo", "go", "docker", "kubectl", "gh", "brew", "uv", "pip", "pip3", "mk", "kairos", "launchctl", "wrangler", "xcodebuild"]);
const RUNS_FILE = new Set(["node", "python", "python3", "bash", "sh", "zsh", "tsx", "bun", "deno", "osascript", "ruby"]);
const base = (w: string) => w.split("/").at(-1) ?? w;
const plain = (w: string) => /^[a-z][a-z:-]{0,19}$/i.test(w);
const words = (s: string) => s.trim().replace(/^[({]+\s*/, "").split(/\s+/).filter(Boolean);

function labelOf(segment: string): string | undefined {
	let w = words(segment);
	for (;;) {
		while (w[0] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) w = w.slice(1);
		const c = w[0] && base(w[0]);
		if (c === "env") { w = w.slice(1); while (w[0] && (w[0].startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]))) w = w.slice(1); }
		else if (c === "timeout" || c === "gtimeout") { w = w.slice(1); while (w[0] && (w[0].startsWith("-") || /^\d/.test(w[0]))) w = w.slice(/^-[sk]$/.test(w[0]) ? 2 : 1); }
		else if (c && WRAP.has(c)) { w = w.slice(1); while (w[0]?.startsWith("-")) w = w.slice(1); }
		else break;
	}
	const cmd = w[0] && base(w[0]).replace(/[^\w.+-]/g, "");
	if (!cmd || SCENE.has(cmd)) return undefined;
	if (cmd === "ssh") {
		let i = 1;
		while (w[i]?.startsWith("-")) i += /^-[bcDEeFIiJLlmOopQRSWw]$/.test(w[i]!) ? 2 : 1;
		const host = (w[i] ?? "").split("@").at(-1)!.replace(/[^\w.-]/g, "").slice(0, 24);
		const remote = commandLabel(w.slice(i + 1).join(" ").replace(/^['"]|['"]$/g, "")).split(" ")[0];
		return ["ssh", host, remote].filter(Boolean).join(" ");
	}
	const out = [cmd.slice(0, 24)];
	if (SUB.has(cmd)) { for (const x of w.slice(1)) { if (out.length === 3 || !plain(x)) break; out.push(x); if (!["run", "exec", "-m"].includes(x) && out.length >= 2) break; } }
	else if (RUNS_FILE.has(cmd)) {
		const x = w[1];
		if (x === "--test" || x === "test") out.push(x);
		else if (x === "-m" && w[2] && plain(w[2])) out.push("-m", w[2]);
		else if (x && /^[\w./-]+\.(mjs|cjs|js|ts|py|sh)$/.test(x)) out.push(base(x).slice(0, 32));
	}
	return out.join(" ");
}

/** Split at && || ; | and newlines, but not inside quotes (ssh host 'cd x && make' is one command). */
function segments(s: string): string[] {
	const out: string[] = []; let cur = "", q = "";
	for (let i = 0; i < s.length; i++) {
		const c = s[i]!;
		if (q) { if (c === q) q = ""; cur += c; }
		else if (c === "'" || c === '"') { q = c; cur += c; }
		else if (c === ";" || c === "\n" || c === "|" || (c === "&" && s[i + 1] === "&")) { out.push(cur); cur = ""; if (s[i + 1] === c) i++; }
		else cur += c;
	}
	out.push(cur);
	return out;
}

const TEST = /^(node (--test|test|test-run\.mjs|ratchet\.mjs|deploy-gate\.mjs)|(npm|pnpm|yarn) (run )?(test|check|ratchet|t)\b|pytest|python3? -m (pytest|unittest)|swift test|make (test|check|doctor)|cargo test|go test|npx playwright|xcodebuild)|^ssh \S+ (pytest|make)$/;
/** A label that names a test run. */
export const isTest = (label: unknown) => typeof label === "string" && TEST.test(label);

/** `cd /tmp/x && FOO=1 timeout 60 npm run check` -> "npm run check". Of several commands, a test run wins, else the first that does work. */
export function commandLabel(command: unknown): string {
	if (typeof command !== "string") return "";
	const head = command.split(/<<-?\s*['"]?\w+/)[0]!;
	const labels = segments(head).map(labelOf).filter((x): x is string => !!x);
	return (labels.find(isTest) ?? labels[0] ?? "").slice(0, 60);
}

// ---- report ----
interface Call { what: string; ms: number; at: number }
export interface Report {
	id: string; name: string | null; parent: string | null; from: number; to: number;
	/** Seconds. active = inside a turn; waiting = idle with a job, helper or chat open; idle = nothing open. */
	active: number; waiting: number; idle: number;
	tests: number; tools: number; model: number; other: number;
	waitedOn: string[];
	/** False: no model answer is in the log, so any time it took is part of `other`. */
	modelKnown: boolean;
	interruptions: { reloads: number; midTurn: number; crashes: number; errors: number; modelSwitches: number; accountSwitches: number };
	calls: number; turns: number; slowest: Call[];
}

/** The longest a turn with no new line is still counted as working (seconds). */
const OPEN_TURN_S = 2 * 3600;
const overlap = (a: number, b: number, from: number, to: number) => Math.max(0, Math.min(b, to) - Math.max(a, from));

/** A session's `turn` lines from the add-on that writes them. */
export type Turns = (id: string) => Event[];
/** One session's events. The add-on's turns stand in for the ones in phi's own log, never beside them. */
export function eventsOf(id: string, r = root(), turns?: Turns): Event[] {
	const own = read("session", id, r);
	return turns ? [...own.filter(e => e.event !== "turn"), ...turns(id)].sort((a, b) => a.ts - b.ts) : own;
}

/** Fold one agent's events between `from` and `to` (unix seconds). Tool time is summed, so parallel calls can add up to more than the clock. */
export function report(id: string, rows: Event[], from: number, to: number): Report {
	const r: Report = { id, name: null, parent: null, from, to, active: 0, waiting: 0, idle: 0, tests: 0, tools: 0, model: 0, other: 0, waitedOn: [], modelKnown: rows.some(e => e.event === "turn"),
		interruptions: { reloads: 0, midTurn: 0, crashes: 0, errors: 0, modelSwitches: 0, accountSwitches: 0 }, calls: 0, turns: 0, slowest: [] };
	type Phase = "busy" | "idle" | "off";
	let state = "off" as Phase, since = 0, open: string[] = [], model = "", account = "", ended = true;
	const on = new Set<string>();
	const close = (at: number) => {
		const s = overlap(since, at, from, to);
		if (state === "busy") r.active += s;
		else if (state === "idle") { if (open.length) { r.waiting += s; if (s > 0) for (const x of open) on.add(x); } else r.idle += s; }
	};
	const go = (next: typeof state, at: number) => { close(at); state = next; since = at; };
	for (const e of rows) {
		if (e.ts > to) break;
		const inside = e.ts >= from;
		if (typeof e.name === "string" && e.event === "started") r.name = e.name;
		if (typeof e.parent === "string") r.parent = e.parent;
		if (e.event === "started") {
			if (!ended && inside) r.interruptions.crashes++;
			ended = false; go("idle", e.ts); open = [];
		} else if (e.event === "ended") { ended = true; go("off", e.ts); }
		else if (e.event === "busy") go("busy", e.ts);
		else if (e.event === "idle") { go("idle", e.ts); open = Array.isArray(e.open) ? e.open.map(String) : []; }
		else if (e.event === "reload") { // a clean stop: the same process comes back with its own `started`
			ended = true; go("off", e.ts);
			if (inside) { r.interruptions.reloads++; if (e.midTurn) r.interruptions.midTurn++; }
		}
		else if (e.event === "tool" && inside) {
			const ms = Number(e.ms) || 0, label = typeof e.label === "string" ? e.label : "";
			r.calls++; if (isTest(label)) r.tests += ms / 1000; else r.tools += ms / 1000;
			r.slowest.push({ what: `${e.tool}${label ? ` ${label}` : ""}${e.ok === false ? " (failed)" : ""}`, ms, at: e.ts });
		} else if (e.event === "turn") {
			if (inside) {
				const ms = Number(e.ms) || 0;
				r.turns++; r.model += ms / 1000;
				if (e.stop === "error") r.interruptions.errors++;
				if (ms) r.slowest.push({ what: `model ${e.model ?? ""}`.trim(), ms, at: e.ts });
			}
			const m = String(e.model ?? ""), a = String(e.account ?? "");
			if (inside && model && m && m !== model) r.interruptions.modelSwitches++;
			if (inside && account && a && a !== account) r.interruptions.accountSwitches++;
			if (m) model = m; if (a) account = a;
		}
	}
	// Still idle at the end of the log: idle until the range ends. Still in a turn: the call running now writes its line
	// only when it ends, so count it, but no longer than OPEN_TURN_S (a process that died mid-turn must not count for ever).
	const last = rows.length ? rows.at(-1)!.ts : since;
	close(state === "busy" ? Math.min(to, last + OPEN_TURN_S) : state === "idle" ? to : since);
	r.other = Math.max(0, r.active - r.tests - r.tools - r.model);
	r.waitedOn = [...on].sort();
	r.slowest = r.slowest.sort((a, b) => b.ms - a.ms).slice(0, 5);
	return r;
}

/** Session ids whose id, name or helper run id starts with `who` (newest first). */
export function find(who: string, r = root()): string[] {
	const hit: { id: string; ts: number }[] = [];
	for (const id of subjects("session", r)) {
		const s = read("session", id, r).filter(e => e.event === "started");
		if (!s.length) continue;
		if (id.startsWith(who) || s.some(e => e.name === who || (typeof e.run === "string" && e.run.startsWith(who)))) hit.push({ id, ts: s.at(-1)!.ts });
	}
	return hit.sort((a, b) => b.ts - a.ts).map(x => x.id);
}

const span = (s: number) => s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;
const clock = (ts: number) => { const d = new Date(ts * 1000); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const stops = (r: Report) => { const i = r.interruptions; return [[i.reloads, `reload${i.midTurn ? ` (${i.midTurn} mid-turn)` : ""}`], [i.crashes, "crash"], [i.errors, "model error"], [i.modelSwitches, "model switch"], [i.accountSwitches, "account switch"]].filter(x => x[0]).map(x => `${x[0]} ${x[1]}`); };
const shares = (r: Report): [string, number][] => [["tests", r.tests], ["other tools", r.tools], ["model", r.model], ["waiting", r.waiting], ["other", r.other]];

export function reportLines(r: Report): string[] {
	const total = r.active + r.waiting || 1, pct = (s: number) => `${Math.round(100 * s / total)}%`.padStart(4);
	const out = [`${r.name ?? r.id.slice(0, 13)}${r.parent ? ` (helper of ${r.parent.slice(0, 13)})` : ""}  ${clock(r.from)} to ${clock(r.to)}: ${span(r.active)} working, ${span(r.waiting)} waiting, ${span(r.idle)} idle`];
	for (const [k, s] of shares(r)) if (k === "model" && !r.modelKnown) out.push(`  ${k.padEnd(12)} unknown  part of other`); else out.push(`  ${k.padEnd(12)} ${span(s).padStart(7)} ${pct(s)}${k === "waiting" && r.waitedOn.length ? `  on ${r.waitedOn.join(", ")}` : k === "model" ? `  ${r.turns} answers` : k === "other tools" ? `  ${r.calls} tool calls in all` : ""}`);
	out.push(`  interruptions: ${stops(r).join(", ") || "none"}`);
	if (r.slowest.length) { out.push("  slowest:"); for (const c of r.slowest) out.push(`    ${span(c.ms / 1000).padStart(7)}  ${clock(c.at)}  ${c.what}`); }
	return out;
}

/** For doctor: one line per agent that worked since `from` (files not touched since then are not opened). */
export function todayLines(from: number, to = Date.now() / 1000, r = root(), turns?: Turns): string[] {
	const dir = join(r, one("session")), out: { s: number; line: string }[] = [];
	let files: string[] = []; try { files = readdirSync(dir).filter(f => f.endsWith(".jsonl")); } catch { return []; }
	for (const f of files) {
		try { if (statSync(join(dir, f)).mtimeMs / 1000 < from) continue; } catch { continue; }
		const id = f.slice(0, -6), x = report(id, eventsOf(id, r, turns), from, to);
		if (x.active < 60) continue;
		const top = shares(x).sort((a, b) => b[1] - a[1])[0]!;
		out.push({ s: x.active, line: `  ${(x.name ?? (x.parent ? `helper ${id.slice(0, 8)}` : id.slice(0, 13))).padEnd(22)} ${span(x.active).padStart(7)} working   most: ${top[0]} ${Math.round(100 * top[1] / (x.active + x.waiting || 1))}%   ${stops(x).join(", ") || "no interruptions"}` });
	}
	return out.sort((a, b) => b.s - a.s).map(x => x.line);
}

/** Days of session events to keep (brook 11-13, via 4u: "30 days, turn it on"). Only the session folder; the hub service
 *  runs prune() once a day. */
export const KEEP_DAYS = 30;
/** Delete session event files not written for `days` days. -> the ids removed. */
export function prune(days = KEEP_DAYS, now = Date.now(), r = root()): string[] {
	if (!(days > 0)) return [];
	const dir = join(r, one("session")), gone: string[] = [];
	let files: string[] = []; try { files = readdirSync(dir).filter(f => f.endsWith(".jsonl")); } catch { return []; }
	for (const f of files) try { if (now - statSync(join(dir, f)).mtimeMs > days * 86_400_000) { unlinkSync(join(dir, f)); gone.push(f.slice(0, -6)); } } catch { /* next */ }
	return gone;
}
