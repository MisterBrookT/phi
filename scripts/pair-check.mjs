#!/usr/bin/env node
// Does a phi commit work with the add-on that is live? Runs the command of config release.pairCheck on a folder of that commit,
// built as the Mac builds a release. scripts/publish.mjs runs it before a version goes out; by hand:
//   node scripts/pair-check.mjs <commit>
// The command gets the folder as its last argument. Exit 0 = they work together (or its first word is "off": nothing was checked),
// 3 = they do not, anything else = the check itself is broken, which says nothing about the commit. Bad is asked a second time:
// only bad twice is bad. A normal publish stops on bad and on broken (tools 2027-01-02); a rollback never runs this.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "./release.mjs";

/** A check that hangs must not hold a publish: after this it is stopped (SIGTERM, so it can clean up) and counts as broken. */
const LIMIT_MS = 10 * 60_000;
const line = e => String(e?.stderr || e?.message || e).trim().split("\n")[0];

/** One run of the command: { result, why }. One that had to be stopped is broken, whatever it answers on its way out. */
function ask(command, dir, limitMs) {
	const r = spawnSync(command[0], [...command.slice(1), dir], { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", timeout: limitMs });
	const said = (r.stdout ?? "").trim();
	if (said) console.log(said);
	if (r.error) return { result: "broken", why: r.error.code === "ETIMEDOUT" ? `stopped after ${limitMs / 60_000} min` : line(r.error) };
	if (r.status === 0) return { result: /^off\b/.test(said) ? "off" : "good", why: "" };
	// What it said names both versions and the tests that failed.
	if (r.status === 3) return { result: "bad", why: said.split("\n").map(l => l.trim()).join("; ") };
	return { result: "broken", why: r.signal ? `ended by ${r.signal}` : `exit ${r.status}` };
}

const SAYS = {
	off: () => "pair check: OFF, this commit was not tested with the live add-on",
	good: () => "pair check: good, it works with the live add-on",
	bad: () => "pair check: BAD twice, it does not work with the live add-on",
	broken: why => `pair check: the check is broken, not the commit (${why})`,
};

/** -> { result: "off" | "good" | "bad" | "broken", why }. Never throws. */
export function pairCheck(commit, { command, repoDir, make = build, limitMs = LIMIT_MS, say = console.log }) {
	let tmp, got = { result: "off", why: "" };
	try {
		if (command?.length) {
			const sha = execFileSync("git", ["-C", repoDir, "rev-parse", "--short=12", `${commit}^{commit}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
			tmp = mkdtempSync(join(tmpdir(), "phi-pair-check-"));
			const dir = join(tmp, sha);
			make(sha, { repoDir, dir });
			got = ask(command, dir, limitMs);
			if (got.result === "bad") { say("pair check: bad; once more, to be sure"); got = ask(command, dir, limitMs); }
		}
	} catch (e) { got = { result: "broken", why: line(e) }; }
	finally { if (tmp) rmSync(tmp, { recursive: true, force: true }); }
	say(SAYS[got.result](got.why));
	return got;
}

if (import.meta.main) {
	const { releaseKnobs } = await import("./release-gate.mjs"), commit = process.argv[2];
	if (!commit || commit.startsWith("-")) { console.error("usage: node scripts/pair-check.mjs <commit>"); process.exit(2); }
	const { result } = pairCheck(commit, { command: (await releaseKnobs()).pairCheck, repoDir: new URL("..", import.meta.url).pathname });
	process.exitCode = { good: 0, off: 0, bad: 3 }[result] ?? 2;
}
