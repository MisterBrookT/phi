// A PR's title and text become the commit message on main, in a public repo, for good (tools 2026-12-26). So they follow the
// files' rule on private names (tests/flow-no-private-names.test.mjs), and an empty text fails: the history would say nothing.
//   node scripts/pr-text.mjs <pr>                 check it as it is now (pr.yml, job `test (locked)`)
//   node scripts/pr-text.mjs <pr> --merge <sha>   check it, then squash-merge exactly that commit with exactly the text checked
// A text edited after the run starts no new run, so a merge by hand goes through --merge.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PRIVATE = /brooktang\.fun|tangyinghao|Chen Kai|10\.197\.57\.46|yinghaotang\d*@|tangdemacbook|tailafcdb0|唐英豪|英豪|Yinghao Tang|Tang Yinghao/;

/** What is wrong with this PR's text; empty = fine. Never repeats the private name: the log is public too. */
export function textFaults({ title, body }) {
	const text = (body ?? "").replace(/<!--[\s\S]*?-->/g, "").trim(), faults = [];
	if (!text) faults.push("the PR text is empty: say what changed, why, and its test");
	for (const [where, s] of [["title", title ?? ""], ["text", body ?? ""]]) s.split("\n").forEach((line, i) => { if (PRIVATE.test(line)) faults.push(`a private name in the PR's ${where}, line ${i + 1}`); });
	return faults;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	const [pr, flag, sha] = process.argv.slice(2), repo = process.env.GITHUB_REPOSITORY || "MisterBrookT/phi";
	if (!/^\d+$/.test(pr ?? "") || (flag && (flag !== "--merge" || !/^[0-9a-f]{40}$/.test(sha ?? "")))) { console.error("usage: node scripts/pr-text.mjs <pr> [--merge <full commit sha>]"); process.exit(2); }
	const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input });
	const { title, body } = JSON.parse(gh(["api", `repos/${repo}/pulls/${pr}`]));
	const faults = textFaults({ title, body });
	for (const f of faults) console.error(`[pr-text] #${pr}: ${f}`);
	if (faults.length) process.exit(1);
	console.log(`[pr-text] #${pr}: ok`);
	if (flag) console.log(gh(["pr", "merge", pr, "-R", repo, "--squash", "--match-head-commit", sha, "--subject", `${title} (#${pr})`, "--body-file", "-"], body));
}
