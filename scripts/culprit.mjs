// brook 12-06 (close the nightly loop): which commit broke tonight's real failures, and the list the health item shows.
// Real failure = a failing test whose file also failed when rerun alone (ratchet's rerun; passed alone = flaky, never
// bisected). Only those files are bisected over the commits since the last green nightly, in the nightly's worktree.
// Flake-aware: a commit counts as bad only when the files fail twice in a row there. Bounded: at most 10 steps and
// 20 minutes, else "culprit unknown". Our own binary search instead of `git bisect run`: same idea, testable with fakes,
// and the worktree is put back on the night's head afterwards. No auto-revert, no fix agent (brook 12-06): the loop ends
// at the 4u health item, which carries everything a session needs to start (tests, first error, culprit, rerun command).

/** 12-25: with `good` (the commit before the oldest), a commit is named only when the files pass on the one before it.
 *  commits = oldest..newest after the last green head (the newest is tonight's head, known bad). `failsAt(sha)` ->
 *  true when the files fail there. -> {sha} | {unknown: why}. */
export async function bisect({ commits, good, failsAt, maxSteps = 10, budgetMs = 20 * 60_000, now = Date.now }) {
	if (!commits.length) return { unknown: "no commits since the last green night" };
	const t0 = now(), badAt = async sha => await failsAt(sha) && await failsAt(sha); // twice in a row
	let lo = -1, hi = commits.length - 1, steps = 0; // commits[lo] good (-1 = last green), commits[hi] bad
	while (hi - lo > 1) {
		if (steps >= maxSteps || now() - t0 > budgetMs) return { unknown: `over the bisect bound (${steps} steps)` };
		const mid = (lo + hi) >> 1; steps++;
		if (await badAt(commits[mid])) hi = mid; else lo = mid;
	}
	if (lo < 0 && good && await badAt(good)) return { unknown: "it already fails where it last passed" };
	return { sha: commits[hi] };
}

/** "subject (#124)" -> {pr: 124, title: "subject"}. */
export const prOf = subject => { const m = /^(.*?)\s*\(#(\d+)\)\s*$/.exec(subject ?? ""); return m ? { pr: Number(m[2]), title: m[1] } : { title: subject ?? "" }; };

/** -> [{file, name, error, culprit?}] for the real failures (file not flaky), at most `max`. */
export const failureList = (results, flaky, culprit, max = 20) => results.filter(t => t.status === "fail" && !flaky.includes(t.file)).slice(0, max)
	.map(t => ({ file: t.file, name: t.name, error: String(t.error ?? "").split("\n")[0].slice(0, 160), ...(culprit ? { culprit } : {}) }));

const short = f => f.replace(/^.*\//, "").replace(/\.test\.(mjs|ts|js)$/, "");
/** The health item text: per file "<name> xN" and its culprit ({file: {sha, pr, title} | {unknown}}), the first error, the
 *  exact rerun command. */
export function failureText(failures, culprits = {}) {
	const by = new Map();
	for (const f of failures) by.set(f.file, (by.get(f.file) ?? 0) + 1);
	const files = [...by.keys()], since = culprit => culprit?.sha ? ` red since ${culprit.pr ? `#${culprit.pr} (${culprit.title})` : culprit.sha.slice(0, 7)}` : " (culprit unknown)";
	const first = failures[0];
	return `main broke: ${files.map(f => `${short(f)} x${by.get(f)}${since(culprits[f])}`).join(", ")}; first: ${first.file} > ${first.name}${first.error ? `: ${first.error}` : ""}; rerun: node --test ${files.join(" ")}`;
}
