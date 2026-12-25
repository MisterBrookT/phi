#!/usr/bin/env node
// The last step of the GitHub workflow `nightly`: the ratchet run's result (.ratchet/) -> nightly.json, the artifact pi-x's
// health check reads: {sha, at, ok, files, breaks, flaky, known, problem}. files: how many test files ran; breaks and flaky:
// file paths; known: [{file, at}], quarantined files that were red or flaky; problem: why it is red when no file broke.
// Exits 1 when red, so the run is red on GitHub too.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sortRed } from "./nightly-breaks.mjs";
import { readQuarantine } from "./quarantine.mjs";
import { parseJunit, suiteEnv, suitePreload } from "./ratchet.mjs";
import { BUDGET, TEST_FLAGS } from "./test-run.mjs";

const root = join(import.meta.dirname, "..");

/** `last`: .ratchet/last.json, `tests`: the parsed junit rows (both undefined when the suite did not end), `allowed`: the
 * ratchet's known_failures ([{test, file?}]), which are not breaks. */
export async function nightResult({ sha, at, last, tests = [], allowed = [], quarantined, failsAlone }) {
	const files = new Set(tests.map(t => t.file).filter(Boolean)).size;
	if (!last) return { sha, at, ok: false, files, breaks: [], flaky: [], known: [], problem: "the suite ended without a result" };
	const flaky = last.flaky ?? [], red = [...new Set(tests.filter(t => t.status === "fail" && !allowed.some(e => e.test === t.name && (!e.file || e.file === t.file))).map(t => t.file))].filter(f => !flaky.includes(f));
	const { breaks, known } = await sortRed(red, quarantined, failsAlone);
	known.push(...quarantined.filter(q => flaky.includes(q.file)).map(({ file, at }) => ({ file, at })));
	const other = (last.problems ?? []).filter(p => !p.startsWith("failed: "));
	const problem = other.join("; ") || (!last.ok && !red.length ? "the ratchet is red and names no test" : "");
	return { sha, at, ok: !breaks.length && !problem, files, breaks, flaky, known, problem };
}

const read = f => { try { return readFileSync(join(root, ".ratchet", f), "utf8"); } catch { return undefined; } };
const failsOnce = file => spawnSync(process.execPath, [...suitePreload(root), ...TEST_FLAGS, "--test", file], { cwd: root, env: suiteEnv(process.env, ""), stdio: "ignore", timeout: BUDGET.hangMs }).status !== 0;

if (import.meta.main) {
	const last = read("last.json"), xml = read("junit.xml");
	const r = await nightResult({ sha: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), at: new Date().toISOString(),
		last: last && JSON.parse(last), tests: xml ? parseJunit(xml) : [],
		allowed: JSON.parse(readFileSync(join(root, "tests/ratchet.json"), "utf8")).known_failures, quarantined: readQuarantine(root).files, failsAlone: f => failsOnce(f) && failsOnce(f) });
	writeFileSync(join(root, "nightly.json"), JSON.stringify(r, null, 2) + "\n");
	console.log(JSON.stringify(r, null, 2));
	process.exit(r.ok ? 0 : 1);
}
