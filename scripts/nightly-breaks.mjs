// The night's failures, sorted for whoever fixes them (tools 2026-12-25, nightly owners). A failing file is a "new break",
// unless tests/quarantine.json lists it and it passes at least once when rerun alone: then it is "known flaky" and does not
// make the night red. At most HANDOUTS files a night are handed out (kv nightly `handout`; pi-x's health runner sends each
// to the session that owns it): new breaks first, then the red flaky file that has been in quarantine longest. A file
// handed out before is not handed out again while it stays red or quarantined.

export const HANDOUTS = 2;

/** Files red tonight -> {breaks, known}. `quarantined`: [{file, at}]; `failsAlone(file)`: red in every further rerun alone. */
export async function sortRed(files, quarantined, failsAlone) {
	const at = new Map(quarantined.map(q => [q.file, q.at])), breaks = [], known = [];
	for (const file of new Set(files)) {
		if (at.has(file) && !await failsAlone(file)) known.push({ file, at: at.get(file) });
		else breaks.push(file);
	}
	return { breaks, known };
}

const id = x => `${x.repo}\0${x.file}`;
/** `breaks` and `known` are [{repo, file, at?}] of every repo;
 *  `handed`: what earlier nights handed out; `quarantined`: everything in quarantine now. -> {handout, handed}. */
export function pickHandout({ breaks, known, quarantined, handed = [] }, max = HANDOUTS) {
	const open = new Set([...breaks, ...quarantined].map(id)), kept = handed.filter(h => open.has(id(h))), have = new Set(kept.map(id));
	const flaky = [...known].sort((a, b) => String(a.at).localeCompare(String(b.at)));
	// A flaky file handed out earlier that now fails every time is a new break: its owner hears of it again.
	const fresh = [...breaks.filter(b => !kept.some(h => id(h) === id(b) && h.kind === "break")).map(b => ({ ...b, kind: "break" })),
		...flaky.filter(f => !have.has(id(f))).map(f => ({ ...f, kind: "flaky" }))];
	const handout = fresh.slice(0, max), now = new Set(handout.map(id));
	return { handout, handed: [...kept.filter(h => !now.has(id(h))), ...handout.map(({ repo, file, kind }) => ({ repo, file, kind }))] };
}

/** Where a file red tonight last passed: last night's head, or for one red last night too what that night recorded. */
export const lastPass = (files, last) => Object.fromEntries(files.map(f => [f, (last?.fails ?? []).some(k => k.split("\0")[0] === f) ? last.lastPass?.[f] ?? last.lastGreen : last?.head]).filter(([, sha]) => sha));
