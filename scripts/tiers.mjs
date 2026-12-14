// brook 2026-12-08 (hub skills/code/testing.md rule 4): the tiers file and the run report.
// tests/tiers.json {seconds: {file: s}} holds each pr-run file's measured time, min(wall, CPU) (load on the shared runner
// stretches wall, not CPU), for files at or over FLOOR_S; a file not listed is expected under it. The pr run fails when a
// file and its entry are more than BAND x apart, both raised to FLOOR_S first (under that, runner noise dominates).
// Refresh from a real CI run: download the `timings` artifact and run
//   node scripts/tiers.mjs --refresh <timings.jsonl>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
export const TIERS_FILE = join(root, "tests/tiers.json");
export const FLOOR_S = 5, BAND = 1.5;

/** A timing row -> seconds: min(wall, CPU) when CPU was measured. */
export const secondsOf = r => Math.min(r.ms, r.cpuMs ?? r.ms) / 1000;

/** -> one line per file whose measured seconds and tiers.json entry are > BAND x apart. */
export function drift(rows, seconds) {
	const bad = [];
	for (const r of rows) {
		if (!r.name?.startsWith("tests/")) continue;
		const s = secondsOf(r), want = seconds[r.name] ?? 0, a = Math.max(s, FLOOR_S), b = Math.max(want, FLOOR_S);
		if (Math.max(a, b) > BAND * Math.min(a, b)) bad.push(`${r.name}: measured ${s.toFixed(1)} s, tests/tiers.json ${want ? `${want} s` : `unlisted (< ${FLOOR_S} s)`} (> ${BAND}x apart): make it cheaper or refresh tests/tiers.json from CI`);
	}
	return bad;
}

/** The run's total and its 10 slowest files, printed on every run. */
export function report(name, ms, rows) {
	const top = [...rows].sort((x, y) => y.ms - x.ms).slice(0, 10);
	return `${name}: ${(ms / 1000).toFixed(1)} s total, ${rows.length} files. 10 slowest (wall, CPU, peak MB):\n`
		+ top.map(r => `${(r.ms / 1000).toFixed(1).padStart(6)} s ${r.cpuMs != null ? `${(r.cpuMs / 1000).toFixed(1).padStart(6)} s ${String(r.rssMb).padStart(5)} MB` : ""}  ${r.name}`).join("\n");
}

export const readTiers = (file = TIERS_FILE) => JSON.parse(readFileSync(file, "utf8"));

/** Rewrite the seconds from a run's rows: files at or over FLOOR_S listed (slowest first), the rest dropped. */
export function refresh(rows, file = TIERS_FILE) {
	const t = readTiers(file), seconds = {};
	for (const r of rows) if (r.name?.startsWith("tests/") && secondsOf(r) >= FLOOR_S) seconds[r.name] = +secondsOf(r).toFixed(1);
	t.seconds = Object.fromEntries(Object.entries(seconds).sort((x, y) => y[1] - x[1]));
	writeFileSync(file, JSON.stringify(t, null, 1) + "\n");
	return t;
}

if (import.meta.main) {
	const i = process.argv.indexOf("--refresh");
	if (i < 0 || !process.argv[i + 1]) { console.error("usage: node scripts/tiers.mjs --refresh <timings.jsonl>"); process.exit(2); }
	const rows = readFileSync(process.argv[i + 1], "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
	console.log(`${Object.keys(refresh(rows).seconds).length} files listed in tests/tiers.json`);
}
