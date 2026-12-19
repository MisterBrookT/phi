// brook 12-19 (perf-bench): the nightly perf numbers (scripts/perf.mjs) live in ~/.phi/perf.jsonl, one JSON line a night
// ({at, load, metrics: {name: number | null}, notes}), kept 60 days, like ~/.phi/timings.jsonl that the "tests (7 d)" line
// reads. A metric is red when tonight is >= +20% over its 7-day median; fewer than 3 earlier nights = no verdict yet.
export const KEEP_DAYS = 60, WINDOW_DAYS = 7, MIN_POINTS = 3, RED_RATIO = 1.2;
/** A rise smaller than this (ms, or MB for memory) is noise, never red: sub-ms hub timings jump +20% on their own. */
export const MIN_RISE = 5;
const DAY = 864e5;

export const median = xs => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); if (!s.length) return undefined; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** One metric tonight against earlier nights' values (last 7 days). -> {verdict: red|ok|none|skip, median?, pct?}. */
export function verdict(now, earlier) {
	if (!Number.isFinite(now)) return { verdict: "skip" };
	const pts = earlier.filter(Number.isFinite);
	if (pts.length < MIN_POINTS) return { verdict: "none" };
	const m = median(pts), pct = m > 0 ? Math.round(100 * (now / m - 1)) : 0;
	return { verdict: m > 0 && now >= RED_RATIO * m && now - m >= MIN_RISE ? "red" : "ok", median: m, pct };
}

/** Tonight's row against the history -> nightly log lines ("perf: <metric> <now> vs 7d median <m> (+x%)" for red). */
export function perfLines(rows, tonight) {
	const t = Date.parse(tonight.at), week = rows.filter(r => r !== tonight && Date.parse(r.at) < t && t - Date.parse(r.at) <= WINDOW_DAYS * DAY);
	const out = [], skipped = [], waiting = [];
	for (const [name, v] of Object.entries(tonight.metrics ?? {})) {
		const r = verdict(v, week.map(w => w.metrics?.[name]));
		if (r.verdict === "red") out.push(`red: perf: ${name} ${v} vs 7d median ${r.median} (+${r.pct}%)`);
		else if (r.verdict === "skip") skipped.push(name);
		else if (r.verdict === "none") waiting.push(name);
	}
	const n = Object.keys(tonight.metrics ?? {}).length;
	out.push(`perf: ${n - skipped.length}/${n} metrics measured, ${out.length} red${waiting.length ? `, ${waiting.length} without a 7d median yet` : ""}${skipped.length ? `; skipped (run failed): ${skipped.join(", ")}${tonight.notes?.length ? ` (${tonight.notes.join("; ")})` : ""}` : ""}`);
	return out;
}

/** The history kept: rows from the last 60 days, unparseable lines dropped. */
export const trimHistory = (rows, now = Date.now()) => rows.filter(r => r && now - Date.parse(r.at) <= KEEP_DAYS * DAY);
export const parseHistory = text => text.split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
