#!/usr/bin/env node
// Daily cache check (brook 11-09), run by mackit's `cache-watch` service. Reads what plugins/core/cache-watch.ts records,
// prints one line, and writes it to ~/.phi/cache-watch.txt for the footer health slot and the weekly 4u review.
// Exit 1 when any session today had >2 mid-session prompt changes or cache writes >20% of cache reads; else 0 and the line is cleared.
// Usage: node scripts/cache-watch.mjs [YYYY-MM-DD]   (PHI_HOME overrides ~/.phi)
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const home = process.env.PHI_HOME ?? join(homedir(), ".phi");
const d = new Date(), day = process.argv[2] ?? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayOf = (iso) => { const t = new Date(iso); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
// brook 11-20: events are phi.db log "cache-event", daily sums kv "cache-daily" (plugins/core/phidb.ts).
const { createJiti } = await import("jiti");
const db = await createJiti(import.meta.url).import(new URL("../plugins/core/phidb.ts", import.meta.url).pathname);
let events = []; try { events = db.logRead("cache-event", 0, home).map(r => r.data).filter(e => e?.type === "prompt-changed" && dayOf(e.time) === day); } catch {}
let daily = {}; try { daily = db.kvGet("cache-daily", {}, home)[day] ?? {}; } catch {}

const bad = [];
const bySession = new Map();
for (const e of events) { const s = bySession.get(e.session) ?? { name: e.name, n: 0, sections: new Map() }; s.n++; s.name = e.name; for (const x of e.sections ?? []) s.sections.set(x, (s.sections.get(x) ?? 0) + 1); bySession.set(e.session, s); }
for (const s of bySession.values()) if (s.n > 2) {
	const top = [...s.sections].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k).join(", ");
	bad.push(`${s.name} prompt changed ${s.n}x today${top ? `, ${top}` : ""}`);
}
for (const [id, s] of Object.entries(daily)) if (s.cacheRead > 0 ? s.cacheWrite > 0.2 * s.cacheRead : s.cacheWrite > 0) {
	if (bySession.get(id)?.n > 2) continue; // one complaint per session
	bad.push(`${s.name} cache writes ${s.cacheRead ? Math.round(100 * s.cacheWrite / s.cacheRead) + "% of reads" : "with no reads"}`);
}
const out = join(home, "cache-watch.txt");
if (!bad.length) { rmSync(out, { force: true }); console.log("cache: ok"); process.exit(0); }
const line = `cache: ${bad.join("; ")}`;
mkdirSync(home, { recursive: true }); writeFileSync(out, line + "\n");
console.log(line);
process.exit(1);
