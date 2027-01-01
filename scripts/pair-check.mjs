#!/usr/bin/env node
// Does a phi commit work with the add-on that is live? Runs the command of config release.pairCheck on a folder of that commit,
// built as the Mac builds a release. scripts/publish.mjs runs it before a version goes out; by hand:
//   node scripts/pair-check.mjs <commit>
// The command gets the folder as its last argument. Exit 0 = they work together, 3 = they do not, anything else = the check itself
// is broken, which says nothing about the commit. It only reports: nothing is held back (phi 2027-01-02). A rollback never runs it.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "./release.mjs";

/** A check that hangs must not hold a publish: after this it is stopped (SIGTERM, so it can clean up) and counts as broken. */
const LIMIT_MS = 10 * 60_000;
const line = e => String(e?.stderr || e?.message || e).trim().split("\n")[0];

/** What the ended command says: [result, why]. One that had to be stopped is broken, whatever it answers on its way out. */
function answer(r, limitMs) {
	if (r.error) return ["broken", r.error.code === "ETIMEDOUT" ? `stopped after ${limitMs / 60_000} min` : line(r.error)];
	return [{ 0: "good", 3: "bad" }[r.status] ?? "broken", r.signal ? `ended by ${r.signal}` : `exit ${r.status}`];
}

/** -> "off", "good", "bad" or "broken". Never throws. */
export function pairCheck(commit, { command, repoDir, make = build, limitMs = LIMIT_MS, say = console.log }) {
	if (!command?.length) return "off";
	let tmp, result = "broken", why = "";
	try {
		const sha = execFileSync("git", ["-C", repoDir, "rev-parse", "--short=12", `${commit}^{commit}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
		tmp = mkdtempSync(join(tmpdir(), "phi-pair-check-"));
		const dir = join(tmp, sha);
		make(sha, { repoDir, dir });
		const r = spawnSync(command[0], [...command.slice(1), dir], { stdio: "inherit", timeout: limitMs });
		[result, why] = answer(r, limitMs);
	} catch (e) { why = line(e); }
	finally { if (tmp) rmSync(tmp, { recursive: true, force: true }); }
	say(result === "good" ? "pair check: good, it works with the live add-on" : result === "bad" ? "pair check: BAD, it does not work with the live add-on (only reported, nothing is held back)"
		: `pair check: the check itself is broken (${why}); that says nothing about the commit`);
	return result;
}

if (import.meta.main) {
	const { releaseKnobs } = await import("./release-gate.mjs"), commit = process.argv[2];
	if (!commit || commit.startsWith("-")) { console.error("usage: node scripts/pair-check.mjs <commit>"); process.exit(2); }
	const result = pairCheck(commit, { command: (await releaseKnobs()).pairCheck, repoDir: new URL("..", import.meta.url).pathname });
	if (result === "off") console.log("pair check: off (config release.pairCheck is empty)");
	process.exitCode = { good: 0, off: 0, bad: 3 }[result] ?? 2;
}
