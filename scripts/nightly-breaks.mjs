// A failing file is a "new break", unless tests/quarantine.json lists it and it passes at least once when rerun alone: then
// it is "known flaky" and does not make the night red (tools 2026-12-25).

/** Files red tonight -> {breaks, known}. `quarantined`: [{file, at}]; `failsAlone(file)`: red in every further rerun alone. */
export async function sortRed(files, quarantined, failsAlone) {
	const at = new Map(quarantined.map(q => [q.file, q.at])), breaks = [], known = [];
	for (const file of new Set(files)) {
		if (at.has(file) && !await failsAlone(file)) known.push({ file, at: at.get(file) });
		else breaks.push(file);
	}
	return { breaks, known };
}
