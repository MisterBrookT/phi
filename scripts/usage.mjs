#!/usr/bin/env node
// brook 11-20: per-session avg/max CPU % and RSS over the last hour and day, from phi.db log kind `proc-usage`.
import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
const db = new DatabaseSync(join(process.env.PHI_HOME ?? join(homedir(), ".phi"), "phi.db"), { readOnly: true });
for (const [label, ms] of [["last hour", 3600_000], ["last day", 86400_000]]) {
	const rows = db.prepare("SELECT data FROM log WHERE kind='proc-usage' AND at>=?").all(Date.now() - ms).map(r => JSON.parse(r.data));
	const by = new Map();
	for (const r of rows) { const k = `${r.name || r.session || "?"}${r.child ? " (sub)" : ""} pid ${r.pid}`; (by.get(k) ?? by.set(k, []).get(k)).push(r); }
	console.log(`\n${label}: ${by.size} processes`);
	console.log("cpu avg  cpu max  rss avg  rss max  n    session");
	const out = [...by].map(([k, rs]) => ({ k, n: rs.length, ca: rs.reduce((a, r) => a + r.cpu, 0) / rs.length, cm: Math.max(...rs.map(r => r.cpu)), ra: rs.reduce((a, r) => a + r.rss, 0) / rs.length, rm: Math.max(...rs.map(r => r.rss)) })).sort((a, b) => b.ca - a.ca);
	for (const o of out) console.log(`${o.ca.toFixed(1).padStart(6)}%  ${o.cm.toFixed(1).padStart(6)}%  ${String(Math.round(o.ra)).padStart(5)}MB  ${String(o.rm).padStart(5)}MB  ${String(o.n).padEnd(4)} ${o.k}`);
}
