#!/usr/bin/env node
// npm run agents -- [session name | session id | helper run id] [--since 14:00|2h|ISO] [--until 15:30|ISO]
// Where an agent's time went (brook 11-13): tests / other tools / model / waiting / interruptions and the 5 slowest
// calls, read from the session events (state/agents.ts). No name: one line per agent that worked today.
import { fileURLToPath } from "node:url";
import { addonApi } from "../plugins/remote/hub/addon-api.ts";
import { eventsOf, find, report, reportLines, todayLines } from "../state/agents.ts";
import { root } from "../state/index.ts";

/** "14:00" (today), "2h" / "90m" (ago), or anything Date.parse reads -> unix seconds. */
export function when(text, now = Date.now()) {
	let m;
	if ((m = /^(\d{1,2}):(\d{2})$/.exec(text))) { const d = new Date(now); d.setHours(+m[1], +m[2], 0, 0); return d.getTime() / 1000; }
	if ((m = /^(\d+(?:\.\d+)?)([mhd])$/.exec(text))) return (now - +m[1] * { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2]]) / 1000;
	const t = Date.parse(text);
	if (!Number.isFinite(t)) throw new Error(`cannot read the time "${text}": use 14:00, 2h or an ISO date`);
	return t / 1000;
}

/** -> who (none = everyone), from and to in unix seconds; today when no time is given. */
function range(argv, now) {
	const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
	let who, from = midnight.getTime() / 1000, to = now / 1000;
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--since" && argv[i + 1]) from = when(argv[++i], now);
		else if (argv[i] === "--until" && argv[i + 1]) to = when(argv[++i], now);
		else if (!argv[i].startsWith("-") && !who) who = argv[i];
		else throw new Error(`unknown argument "${argv[i]}": npm run agents -- [name|id|run] [--since T] [--until T]`);
	}
	return { who, from, to };
}

export function run(argv, o = {}) {
	const { who, from, to } = range(argv, o.now ?? Date.now()), r = o.root ?? root();
	const turns = o.turns ?? addonApi("account", ["sessionTurns"])?.sessionTurns;
	if (!who) { const lines = todayLines(from, to, r, turns); return lines.length ? ["agents since " + new Date(from * 1000).toTimeString().slice(0, 5), ...lines] : ["no agent worked in that time"]; }
	const ids = find(who, r);
	if (!ids.length) return [`no agent named "${who}" in the log`];
	// A name can be reused and a run can have several helpers: report each that worked in the range.
	const out = ids.map(id => report(id, eventsOf(id, r, turns), from, to)).filter(x => x.active + x.waiting > 0 || ids.length === 1).flatMap(x => [...reportLines(x), ""]);
	return out.length ? out.slice(0, -1) : [`"${who}" did not work in that time`];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	try { console.log(run(process.argv.slice(2)).join("\n")); } catch (e) { console.error(e.message); process.exitCode = 2; }
}
