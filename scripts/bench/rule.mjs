// The bench's arithmetic: which runs count, and when a number is red.
const sorted = xs => [...xs].sort((a, b) => a - b);
export const median = xs => { const s = sorted(xs), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Runs of one part [{metric: value}] -> {metric: {value (median), min, max}}. */
export function summarize(runs) {
	const names = [...new Set(runs.flatMap(r => Object.keys(r)))];
	return Object.fromEntries(names.map(n => { const xs = runs.map(r => r[n]); if (!xs.every(Number.isFinite)) throw new Error(`${n}: not a number in every run`); return [n, { value: median(xs), min: Math.min(...xs), max: Math.max(...xs) }]; }));
}

/** CPU time in the milliseconds of the machine the limits were set on: `reference` is what the fixed work took here. */
export const scaleCpu = (runs, units, factor) => runs.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, units[k]?.startsWith("ms CPU") ? v * factor : v])));

/** The numbers over their limit. A limit of null = shown, not judged, on purpose; a number that is not listed is an error: it
 *  would never be red. */
export function overLimit(result, limits) {
	return Object.entries(result).flatMap(([name, { value }]) => {
		const max = limits[name]?.limit;
		if (max === null) return [];
		if (!Number.isFinite(max)) throw new Error(`${name} has no limit in scripts/bench/limits.json`);
		return value > max ? [`${name} ${value.toFixed(2)} ${limits[name].unit}, limit ${max}`] : [];
	});
}
