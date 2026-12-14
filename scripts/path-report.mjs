#!/usr/bin/env node
// Path probe report (brook 12-04): per path (relay, tailnet) samples, failure %, p50/p90/p99 ms, longest outage
// (consecutive failures) and a per-hour line, from phi.db table path_probe. Usage: scripts/path-report.mjs [--since 24h]
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function sinceMs(s = "24h") { const m = String(s).match(/^(\d+(?:\.\d+)?)([mhd])$/); if (!m) throw Error(`bad --since ${s} (use 30m, 24h, 7d)`); return Number(m[1]) * { m: 60e3, h: 3600e3, d: 86400e3 }[m[2]]; }
export const pct = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p / 100 * sorted.length) - 1)] : null;

/** rows: [{ts, path, ok, ms}] in any order. Outage = longest run of consecutive failures (count, start, end) per path and device. */
export function summarize(rows) {
  const by = new Map();
  for (const r of [...rows].sort((a, b) => a.ts - b.ts)) { if (!by.has(r.path)) by.set(r.path, []); by.get(r.path).push(r); }
  const out = {};
  for (const [path, list] of by) {
    const ms = list.filter(r => r.ok && r.ms != null).map(r => r.ms).sort((a, b) => a - b), fails = list.filter(r => !r.ok).length;
    let best = { n: 0 }; const run = new Map();
    for (const r of list) {
      const d = r.device ?? "";
      if (r.ok) { run.delete(d); continue; }
      const cur = run.get(d) ?? { n: 0, from: r.ts }; cur.n++; cur.to = r.ts; run.set(d, cur);
      if (cur.n > best.n) best = { ...cur };
    }
    const hours = new Map();
    for (const r of list) { const h = Math.floor(r.ts / 3600e3) * 3600e3; if (!hours.has(h)) hours.set(h, []); hours.get(h).push(r); }
    out[path] = {
      samples: list.length, failures: fails, failPct: list.length ? Math.round(1000 * fails / list.length) / 10 : 0,
      p50: pct(ms, 50), p90: pct(ms, 90), p99: pct(ms, 99), outage: best,
      hours: [...hours].map(([h, l]) => { const m = l.filter(r => r.ok && r.ms != null).map(r => r.ms).sort((a, b) => a - b); return { hour: h, samples: l.length, failures: l.filter(r => !r.ok).length, p50: pct(m, 50), p90: pct(m, 90) }; }),
    };
  }
  return out;
}

const hh = t => { const d = new Date(t); return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:00`; };
const mm = t => new Date(t).toTimeString().slice(0, 5);
export function format(s) {
  const lines = [];
  for (const [path, v] of Object.entries(s)) {
    lines.push(`${path}: ${v.samples} samples, ${v.failures} failed (${v.failPct}%), p50 ${v.p50 ?? "-"} ms, p90 ${v.p90 ?? "-"} ms, p99 ${v.p99 ?? "-"} ms, longest outage ${v.outage.n ? `${v.outage.n} in a row (${mm(v.outage.from)}-${mm(v.outage.to)})` : "none"}`);
    for (const h of v.hours) lines.push(`  ${hh(h.hour)}  ${String(h.samples).padStart(4)} samples  ${String(h.failures).padStart(3)} failed  p50 ${h.p50 ?? "-"}  p90 ${h.p90 ?? "-"}`);
  }
  return lines.length ? lines.join("\n") : "no path_probe rows in this window";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf("--since"), since = Date.now() - sinceMs(i > 0 ? process.argv[i + 1] : "24h");
  const file = join(process.env.PHI_HOME ?? join(homedir(), ".phi"), "phi.db");
  let rows = [];
  if (existsSync(file)) { const db = new DatabaseSync(file, { readOnly: true }); try { rows = db.prepare("SELECT ts, device, path, ok, ms FROM path_probe WHERE ts>=? ORDER BY ts").all(since); } catch {} db.close(); }
  console.log(format(summarize(rows)));
}
