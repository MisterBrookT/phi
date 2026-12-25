#!/usr/bin/env node
// `npm run ratchet` (brook 11-13: Phi measured like mlkit's `make doctor`; agreed 11-11: "phi doctor shows two
// numbers, hotspots and coverage, with a ratchet on coverage"). Runs the full suite (`node --test`, nightly job only) with V8 coverage on (NODE_V8_COVERAGE, what --experimental-test-coverage reads), then checks tests/ratchet.json:
//   coverage   line coverage of all source (tests excluded) >= the floor
//   areas      line coverage of each named path list (the strict one: account routing) >= its floor
//   tests      number of test cases >= the floor
//   skips      every skipped test is on the allow-list, with a reason
//   known_failures   every failing test is on this named list (product bugs, each with a reason); it may only shrink
// The floors only go up (tests/scripts/ratchet.test.mjs compares with git HEAD and origin/main).
//   npm run ratchet              run + check; writes .ratchet/last.json (doctor reads it)
//   npm run ratchet -- --raise   also write the measured numbers into tests/ratchet.json when higher, and drop
//                                known failures that now pass
//   npm run ratchet -- --out <file>   write the result there instead of .ratchet/last.json (no new env var: the
//                                     env list is itself a ratchet, tests/core/env.test.mjs)
//   npm run ratchet -- --from <dir>   check an earlier run's v8/ (NODE_V8_COVERAGE) + junit.xml instead of running the suite
// Line coverage is c8's (`c8 report --reporter=json-summary --all` over that dir), tests/ and vendored packages/ left out.
// Not part of pre-push or post-commit: it takes many minutes.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { createWriteStream, existsSync, lstatSync, mkdirSync, readdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { BUDGET, FULL_RUN_REFUSED, TEST_FLAGS, fullRunAllowed, hermeticArgs, yieldToHub } from "./test-run.mjs";
import { runTemp } from "./test-temp.mjs";

const root = join(import.meta.dirname, "..");
const RATCHET_FILE = join(root, "tests/ratchet.json");
const RESULT_FILE = join(root, ".ratchet/last.json");
/** The test files of the full suite. A bare `node --test` also runs scripts/test-run.mjs
 * (its name matches node's default `test-*` pattern), which is the runner, not a test, and exits 2. */
export const TEST_GLOBS = ["tests/*.test.*", "tests/*/*.test.*", "tests/*/*/*.test.*", "tests/*/*/*/*.test.*", "tests/*/*/*/*/*.test.*", "tests/*/*/*/*/*/*.test.*", "packages/*/*.test.*", "state/*.test.*"];

/** Test code is not source: coverage and hotspots leave it out. */
export const isTestPath = f => /(^|\/)(tests?|ios-ui-tests|node_modules)\//.test(f) || /\.test\.(mjs|ts|js)$/.test(f);
/** The source files measured: tracked JS/TS, not tests, not vendored or generated. packages/ is vendored upstream
 * (pi-subagents: ~100k lines that would swamp ours, brook 12-01). The pi-computer-use backend moved into plugins/computer
 * (12-05) and stays out the same way until it has its own tests: VENDORED lists its files. */
export const VENDORED = /^plugins\/subagents\/backend\/|^plugins\/computer\/(actions|architecture|bridge[\w-]*|cdp[\w-]*|coerce|contract|macos-[\w-]+|note|outline[\w-]*|output|permissions|platform[\w-]*|root-selection|runtime|state|view)\.ts$/;
export const isSource = f => /\.(ts|mjs|js)$/.test(f) && !f.endsWith(".d.ts") && !isTestPath(f) && !/^(patches|docs|\.shots|packages)\//.test(f) && !VENDORED.test(f);
const sourceFiles = (cwd = root) => { try { return execFileSync("git", ["ls-files"], { cwd, encoding: "utf8", maxBuffer: 64 << 20 }).split("\n").filter(isSource); } catch { return []; } };

/** Lines that count: not blank, not a comment-only line. -> [{start, end}] char offsets per line, `code` true when counted. */
export function sourceLines(src) {
	const out = [];
	let at = 0, inBlock = false;
	for (const l of src.split("\n")) {
		const t = l.trim();
		let code = !!t;
		if (inBlock) { code = false; if (t.includes("*/")) { inBlock = false; code = !!t.slice(t.indexOf("*/") + 2).trim(); } }
		else if (t.startsWith("//")) code = false;
		else if (t.startsWith("/*")) { const e = t.indexOf("*/", 2); if (e < 0) { inBlock = true; code = false; } else code = !!t.slice(e + 2).trim(); }
		out.push({ start: at, end: at + l.length, code });
		at += l.length + 1;
	}
	return out;
}

/** Every NODE_V8_COVERAGE file in `dir` -> {file: {found, hit}} for `files` (repo-relative source paths), by c8
 * (brook 12-01: a mature tool, not our own V8 parsing). `--all` keeps files no process loaded, at hit 0. */
export function coverageFromV8(dir, files, cwd = root) {
	const out = join(dir, "..", "c8"), real = realpathSync(cwd), want = new Set(files);
	dropTransformed(dir);
	execFileSync(process.execPath, [join(root, "node_modules/c8/bin/c8.js"), "report", `--temp-directory=${dir}`, `--report-dir=${out}`,
		"--reporter=json-summary", "--all", `--src=${real}`,
		...["tests/**", "**/*.test.*", "packages/**", "node_modules/**", "docs/**", "patches/**", ".shots/**", ".ratchet/**", "**/*.d.ts"].map(e => `--exclude=${e}`),
		...[".ts", ".mjs", ".js"].map(e => `--extension=${e}`)], { cwd: real, stdio: "ignore", maxBuffer: 64 << 20 });
	const sum = JSON.parse(readFileSync(join(out, "coverage-summary.json"), "utf8")), cov = {};
	for (const [abs, v] of Object.entries(sum)) { const f = relative(real, realpathSafe(abs)); if (want.has(f)) cov[f] = { found: v.lines.total, hit: v.lines.covered }; }
	rmSync(out, { recursive: true, force: true });
	return cov;
}
/** brook 12-01: a .ts file loaded through jiti (babel to CommonJS, no source map) reports V8 ranges over the transformed
 * code under the file's own URL; c8 merged those with the native type-stripped runs and a file covered 202/205 alone read
 * 115/205 in the full run. Those entries (jiti's wrapper marks them) are dropped in place. */
// jiti's CommonJS wrapper: a second anonymous function at offset 1 inside the module's own, or babel's _interopRequire* helpers.
const isJitiCopy = r => r.functions?.some(fn => /^_interopRequire/.test(fn.functionName) || (fn.functionName === "" && fn.ranges?.[0]?.startOffset === 1));
function dropTransformed(dir) {
	let names = []; try { names = readdirSync(dir).filter(f => f.endsWith(".json")); } catch { return; }
	for (const f of names) {
		const p = join(dir, f); let d; try { d = JSON.parse(readFileSync(p, "utf8")); } catch { continue; }
		const keep = (d.result ?? []).filter(r => !(/\.[mc]?ts$/.test(r.url) && isJitiCopy(r)));
		if (keep.length !== (d.result ?? []).length) writeFileSync(p, JSON.stringify({ ...d, result: keep }));
	}
}
const realpathSafe = p => { try { return realpathSync(p); } catch { return p; } };

/** A path pattern: `dir/` = everything under it, `a/b-*.ts` = `*` matches inside one name, else the exact file. */
export function pathMatches(file, pattern) {
	if (pattern.endsWith("/")) return file.startsWith(pattern);
	if (!pattern.includes("*")) return file === pattern;
	return new RegExp("^" + pattern.split("*").map(s => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*") + "$").test(file);
}

/** Line coverage % (one decimal, rounded down so a floor is never above what was measured) of the non-test files
 * that match `paths` (all of them without `paths`). -> {pct, found, hit, files}; pct is null when nothing matches. */
export function coverageOf(files, paths) {
	let found = 0, hit = 0, n = 0;
	for (const [f, c] of Object.entries(files)) {
		if (isTestPath(f) || (paths && !paths.some(p => pathMatches(f, p)))) continue;
		found += c.found; hit += c.hit; n++;
	}
	return { pct: found ? Math.floor(hit / found * 1000) / 10 : null, found, hit, files: n };
}

const unxml = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
/** node's junit report -> [{name, file, status: "pass" | "fail" | "skip", reason?}], one per test case; `file` is
 * relative to `cwd`. A test inside describe() is named `suite > test`. */
export function parseJunit(xml, cwd = root) {
	const out = [], suites = [];
	const attr = (tag, k) => { const m = new RegExp(`\\s${k}="([^"]*)"`).exec(tag); return m ? unxml(m[1]) : undefined; };
	// brook 12-14 (audit): node writes the real path (macOS /var -> /private/var); a path left absolute never matched the
	// flaky list, so the nightly bisected flaky files as "main broke".
	const real = cwd.replace(/^\/tmp\//, "/private/tmp/"), resolved = realpathSafe(cwd);
	const rel = f => { if (!f) return ""; for (const c of [resolved, real, cwd]) if (f.startsWith(c + "/")) return f.slice(c.length + 1); return f; };
	// Node writes ">" as is inside attribute values, so a tag ends at the first ">" outside quotes.
	const re = /<testsuite\b(?:[^>"]|"[^"]*")*>|<\/testsuite>|<testcase\b(?:[^>"]|"[^"]*")*?(\/>|>)/g;
	let m;
	while ((m = re.exec(xml))) {
		const tag = m[0];
		if (tag.startsWith("</testsuite")) { suites.pop(); continue; }
		if (tag.startsWith("<testsuite")) { suites.push(attr(tag, "name") ?? ""); continue; }
		const t = { name: [...suites, attr(tag, "name") ?? ""].join(" > "), file: rel(attr(tag, "file")), status: "pass" };
		if (m[1] === ">") {
			const end = xml.indexOf("</testcase>", re.lastIndex), body = xml.slice(re.lastIndex, end < 0 ? undefined : end);
			const skip = /<skipped\b(?:[^>"]|"[^"]*")*>/.exec(body);
			if (skip) { t.status = "skip"; t.reason = attr(skip[0], "message"); }
			else if (/<failure\b|<error\b/.test(body)) {
				t.status = "fail"; // brook 12-06: the error goes into the nightly's failure list
				const f = /<(?:failure|error)\b(?:[^>"]|"[^"]*")*>/.exec(body), msg = f && attr(f[0], "message");
				if (msg) t.error = errorHead(msg);
			}
			if (end >= 0) re.lastIndex = end;
		}
		out.push(t);
	}
	return out;
}

/** brook 2026-11-22: failures in a file that passed when rerun alone are 'flaky', not 'fail' (they never turn the
 * ratchet red; last.json lists the files). */
/** The head of a failure message (brook 12-20 via tools: a nightly failure must be matchable to its cause; one line,
 *  "Expected values to be strictly equal:", left out the diff): its first ERROR_LINES non-empty lines, at most ERROR_CHARS. */
export const ERROR_LINES = 6, ERROR_CHARS = 600;
export const errorHead = (msg) => msg.split("\n").map(l => l.trimEnd()).filter(l => l.trim()).slice(0, ERROR_LINES).join("\n").slice(0, ERROR_CHARS);
export const applyFlaky = (tests, flakyFiles) => tests.map(t => t.status === "fail" && flakyFiles.includes(t.file) ? { ...t, status: "flaky" } : t);

/** Rerun each file with a failure once, alone. -> the files that passed (flaky). */
function rerunAlone(files) {
	const flaky = [];
	for (const f of files) {
		const r = spawnSync(process.execPath, [...suitePreload(root), ...TEST_FLAGS, "--test", "--test-reporter=dot", f], { cwd: root, env: suiteEnv(process.env, ""), stdio: "ignore", timeout: BUDGET.hangMs });
		if (r.status === 0) flaky.push(f);
	}
	return flaky;
}

/** One list entry matches a test by exact name, and by file when the entry names one. */
const listed = (list, t) => (list ?? []).find(e => e.test === t.name && (!e.file || e.file === t.file));

/** -> the measured numbers of one run. */
export function measure(cov, tests, cfg) {
	const areas = {};
	for (const [name, a] of Object.entries(cfg.areas ?? {})) {
		const c = coverageOf(cov, a.paths);
		areas[name] = { pct: c.pct, files: c.files, by_path: Object.fromEntries(a.paths.map(p => [p, coverageOf(cov, [p]).pct])) };
	}
	return { coverage: coverageOf(cov).pct, areas, tests: tests.length,
		pass: tests.filter(t => t.status === "pass").length, fail: tests.filter(t => t.status === "fail").length, skip: tests.filter(t => t.status === "skip").length };
}

/** brook 12-02: coverage this far under a floor is measurement noise (full runs on a loaded Mac move it 0.1-0.2 with no
 * code change): a note, not a problem. More than this is a problem. */
export const COVERAGE_NOISE = 0.2;
const under = (pct, floor) => Math.round((floor - pct) * 100) / 100;
/** The measured run against the floors and lists. -> {problems: string[], notes: string[]}; no problems = green. */
export function check(measured, tests, cfg) {
	const problems = [], notes = [];
	if (measured.coverage === null) problems.push("no coverage was measured");
	else if (measured.coverage < cfg.coverage) (under(measured.coverage, cfg.coverage) <= COVERAGE_NOISE ? notes.push(`coverage ${measured.coverage}% is ${under(measured.coverage, cfg.coverage)} under the floor ${cfg.coverage}% (within noise)`) : problems.push(`coverage ${measured.coverage}% is under the floor ${cfg.coverage}%`));
	for (const [name, a] of Object.entries(cfg.areas ?? {})) {
		const pct = measured.areas?.[name]?.pct;
		if (pct === null || pct === undefined) problems.push(`area ${name}: no file matches ${a.paths.join(", ")}`);
		else if (pct < a.coverage) (under(pct, a.coverage) <= COVERAGE_NOISE ? notes.push(`area ${name}: coverage ${pct}% is ${under(pct, a.coverage)} under the floor ${a.coverage}% (within noise)`) : problems.push(`area ${name}: coverage ${pct}% is under the floor ${a.coverage}%`));
	}
	if (measured.tests < cfg.tests) problems.push(`${measured.tests} tests is under the floor ${cfg.tests}`);
	for (const e of [...(cfg.skips ?? []), ...(cfg.known_failures ?? [])]) if (!String(e.reason ?? "").trim()) problems.push(`list entry "${e.test}" has no reason`);
	for (const t of tests) {
		if (t.status === "skip" && !listed(cfg.skips, t)) problems.push(`skipped test not on the allow-list: ${t.file}: ${t.name}`);
		if (t.status === "fail" && !listed(cfg.known_failures, t)) problems.push(`failed: ${t.file}: ${t.name}${t.error ? `\n    ${t.error.split("\n").join("\n    ")}` : ""}`);
	}
	for (const e of cfg.known_failures ?? []) {
		const hits = tests.filter(t => t.name === e.test && (!e.file || e.file === t.file));
		if (hits.length && hits.every(t => t.status === "pass")) notes.push(`known failure now passes, remove it (--raise does): ${e.test}`);
		if (!hits.length) notes.push(`known failure names no test, remove it (--raise does): ${e.test}`);
	}
	for (const e of cfg.skips ?? []) if (!tests.some(t => t.status === "skip" && t.name === e.test && (!e.file || e.file === t.file))) notes.push(`allow-listed skip is not skipped any more, remove it (--raise does): ${e.test}`);
	return { problems, notes };
}

const samePaths = (a, b) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...(b ?? [])].sort());
/** The floor only goes up: every problem in `next` relative to `base` (an earlier tests/ratchet.json). An area whose
 * path list changed is a new measure, so its floor may be set again; known failures may only shrink.
 * The one way down is in the open: a new `resets` entry {date, who, why} (brook's dated decision, e.g. code moved and
 * was measured again) allows lower numbers in that same change. */
export function lowered(base, next) {
	const bad = [];
	if (!base) return bad;
	for (const r of next.resets ?? []) if (!r?.date || !r?.who || !String(r?.why ?? "").trim()) bad.push(`reset entry needs date, who and why: ${JSON.stringify(r)}`);
	if ((next.resets?.length ?? 0) > (base.resets?.length ?? 0)) return bad;
	if ((next.resets?.length ?? 0) < (base.resets?.length ?? 0)) bad.push("a resets entry was removed (the list is the record of every lowering)");
	for (const k of ["coverage", "tests"]) if (typeof base[k] === "number" && !(next[k] >= base[k])) bad.push(`${k} floor lowered: ${base[k]} -> ${next[k]}`);
	for (const [name, a] of Object.entries(base.areas ?? {})) {
		const n = next.areas?.[name];
		if (!n) bad.push(`area ${name} was removed`);
		else if (samePaths(a.paths, n.paths) && !(n.coverage >= a.coverage)) bad.push(`area ${name} floor lowered: ${a.coverage} -> ${n.coverage}`);
	}
	if (Array.isArray(base.known_failures)) for (const e of next.known_failures ?? []) if (!base.known_failures.some(b => b.test === e.test && (b.file ?? "") === (e.file ?? ""))) bad.push(`known failure added: ${e.test} (the list may only shrink: fix the product or the test)`);
	return bad;
}

/** tests/ratchet.json with every floor moved up to what was measured (never down), passing known failures and
 * no-longer-skipped allow-list entries dropped. */
export function raised(cfg, measured, tests) {
	const up = (a, b) => (typeof b === "number" && b > a ? b : a);
	const next = { ...cfg, coverage: up(cfg.coverage, measured.coverage), tests: up(cfg.tests, measured.tests), areas: {} };
	for (const [name, a] of Object.entries(cfg.areas ?? {})) next.areas[name] = { ...a, coverage: up(a.coverage, measured.areas?.[name]?.pct) };
	next.known_failures = (cfg.known_failures ?? []).filter(e => tests.some(t => t.status === "fail" && t.name === e.test && (!e.file || e.file === t.file)));
	next.skips = (cfg.skips ?? []).filter(e => tests.some(t => t.status === "skip" && t.name === e.test && (!e.file || e.file === t.file)));
	return next;
}

/** One line for doctor from .ratchet/last.json (`npm run ratchet` writes it). */
export function lastRunLine(file = RESULT_FILE) {
	let r; try { r = JSON.parse(readFileSync(file, "utf8")); } catch { return "never run (npm run ratchet)"; }
	const d = new Date(r.at), p = n => String(n).padStart(2, "0"), when = Number.isNaN(d.getTime()) ? String(r.at) : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
	return `last ratchet run ${when}, ${r.pass} pass / ${r.fail} fail${r.known_fail ? ` (${r.known_fail} known)` : ""}, coverage ${r.coverage}%${r.ok ? "" : ", RED (npm run ratchet)"}`;
}

/** The suite's env: the caller's, minus NODE_TEST_CONTEXT and every PI_SUBAGENT* (a parent session id made account
 * routing treat each test as that parent's seat), plus the coverage dir. Hermetic like test-run's preload (brook 12-11):
 * no package from this Mac's Pi settings (PHI_PACKAGES="") and a fresh empty PHI_HOME, never the live ~/.phi. */
/** brook 12-17 ("one preload, one path"; nightly 12-16 red with the real HOME): the suite preloads the PR runner's
 * tests/helpers/hermetic.mjs, so each test process gets its own temp HOME, Pi agent dir and PHI_HOME (files leaked kv into
 * each other through one shared home, 12-14), and @real files keep the real paths. Only when the checkout has it (the bisect
 * checks out older commits). */
export const suitePreload = dir => hermeticArgs(dir);

// The runner owns these fallback homes, including those made for reruns and bisects.
// Keep the original identity: callers can change env.PHI_HOME or replace a directory.
const suiteHomes = new Map();
function suiteHome() {
	const home = mkdtempSync(join(realpathSync(tmpdir()), "phi-test-home-"));
	if (!suiteHomes.size) process.once("exit", () => {
		for (const [path, original] of suiteHomes) {
			try {
				const current = lstatSync(path, { bigint: true, throwIfNoEntry: false });
				if (current?.isDirectory() && current.dev === original.dev && current.ino === original.ino)
					rmSync(path, { recursive: true, force: true });
			} catch (error) { console.error(`Cannot clean suite home ${path}: ${error.message}`); }
		}
	});
	suiteHomes.set(home, lstatSync(home, { bigint: true }));
	return home;
}

export function suiteEnv(base, v8) {
	const env = { ...base }; delete env.NODE_TEST_CONTEXT;
	for (const k of Object.keys(env)) if (k.startsWith("PI_SUBAGENT") || k.startsWith("GIT_")) delete env[k]; // GIT_*: see childEnv in test-run.mjs
	return { ...env, PHI_PACKAGES: "", PHI_HOME: suiteHome(), TMPDIR: runTemp(), NODE_V8_COVERAGE: v8 };
}

/** brook 12-08: the 12-07 night never ended (launchd kept the job "running", so 12-08's did not start either, until a
 * reboot): one test file hung and nothing timed it out. Now every test has node's own timeout (--test-timeout), and the
 * suite is killed (whole process group) when it prints no result for STALL_MS or runs past DEADLINE_MS; either way the
 * run ends with a result line (RED). */
export const STALL_MS = 15 * 60_000, DEADLINE_MS = 2 * BUDGET.nightlyMs;

/** The test files still running in process group `pgid` (ps), for the stall message: names the hung file. */
function stuckFiles(pgid) {
	try {
		const out = execFileSync("ps", ["-A", "-o", "pgid=,args="], { encoding: "utf8" });
		const f = out.split("\n").filter(l => l.trim().startsWith(pgid + " ")).map(l => /(\S+\.test\.\w+)\s*$/.exec(l)?.[1]).filter(Boolean);
		return f.length ? `; still running: ${[...new Set(f)].map(x => relative(root, x)).join(", ")}` : "";
	} catch { return ""; }
}

/** Run the suite under coverage; reports land in `dir`. -> {code, stalled?: reason}. `cmd`/`stallMs`/`deadlineMs` are for tests. */
export function runSuite(dir, { cmd, stallMs = STALL_MS, deadlineMs = DEADLINE_MS, env: base = process.env } = {}) {
	mkdirSync(dir, { recursive: true });
	const env = suiteEnv(base, join(dir, "v8"));
	rmSync(join(dir, "v8"), { recursive: true, force: true }); mkdirSync(join(dir, "v8"), { recursive: true });
	const args = cmd ?? [...suitePreload(root), ...TEST_FLAGS, "--test", "--test-reporter=junit", `--test-reporter-destination=${join(dir, "junit.xml")}`,
		"--test-reporter=spec", "--test-reporter-destination=stdout", ...TEST_GLOBS];
	return new Promise(done => {
		const p = spawn(process.execPath, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
		const log = createWriteStream(join(dir, "last.log"));
		let n = 0, stalled, last = Date.now();
		const kill = why => { stalled ??= why + stuckFiles(p.pid); try { process.kill(-p.pid, "SIGKILL"); } catch {} };
		const tick = setInterval(() => { if (Date.now() - last > stallMs) kill(`no test result for ${Math.round(stallMs / 1000)} s`); }, Math.min(10_000, Math.max(50, stallMs / 4)));
		const cap = setTimeout(() => kill(`over the ${Math.round(deadlineMs / 60_000)} min deadline`), deadlineMs);
		const on = d => { last = Date.now(); log.write(d); const k = String(d).split("\n").filter(l => /^\s*[✔✖﹣]/u.test(l)).length; if (k && Math.floor((n + k) / 500) > Math.floor(n / 500)) process.stderr.write(`  ... ${n + k} results\n`); n += k; };
		p.stdout.on("data", on); p.stderr.on("data", on);
		p.on("close", code => { clearInterval(tick); clearTimeout(cap); log.end(() => done({ code, stalled })); });
	});
}

/** The suite was killed: no junit, so no numbers; the run still ends with a result line and a RED last.json. */
function stalledEnd(why, dir, resultFile, t0) {
	const problem = `the suite was killed: ${why} (last output in ${join(dir, "last.log")})`;
	mkdirSync(join(resultFile, ".."), { recursive: true });
	writeFileSync(resultFile, JSON.stringify({ at: new Date().toISOString(), ok: false, tests: 0, pass: 0, fail: 0, known_fail: 0, skip: 0, coverage: null, flaky: [], areas: {}, problems: [problem], seconds: Math.round((Date.now() - t0) / 1000) }, null, "\t") + "\n");
	console.log(`✗ ${problem}`); console.log("ratchet RED: 1 problem(s)");
	process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	// brook 2026-12-03 (dev loop): the full run is the nightly job's only (scripts/test-run.mjs fullRunAllowed).
	if (!process.argv.includes("--from") && !fullRunAllowed()) { console.error(FULL_RUN_REFUSED); process.exit(2); }
	yieldToHub();
	const argv = process.argv.slice(2), opt = { raise: false };
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--raise") opt.raise = true;
		else if ((argv[i] === "--from" || argv[i] === "--out") && argv[i + 1]) opt[argv[i].slice(2)] = argv[++i];
		else { console.error(`unknown argument "${argv[i]}": npm run ratchet [-- --raise] [-- --from <dir>] [-- --out <file>]`); process.exit(2); }
	}
	const raise = opt.raise, fromAt = opt.from ? 0 : -1, resultFile = opt.out ?? RESULT_FILE;
	const dir = opt.from ?? join(root, ".ratchet");
	const cfg = JSON.parse(readFileSync(RATCHET_FILE, "utf8")), t0 = Date.now();
	if (fromAt < 0) { console.error(`running the full suite under coverage (many minutes; log ${join(dir, "last.log")})`); const r = await runSuite(dir); if (r.stalled) stalledEnd(r.stalled, dir, resultFile, t0); }
	if (!existsSync(join(dir, "v8")) || !existsSync(join(dir, "junit.xml"))) { console.error(`no v8/ + junit.xml in ${dir}`); process.exit(2); }
	const cov = coverageFromV8(join(dir, "v8"), sourceFiles());
	let tests = parseJunit(readFileSync(join(dir, "junit.xml"), "utf8")), flaky = [];
	if (fromAt < 0) {
		const failedFiles = [...new Set(tests.filter(t => t.status === "fail" && !listed(cfg.known_failures, t)).map(t => t.file).filter(Boolean))];
		if (failedFiles.length) { console.error(`rerunning ${failedFiles.length} failed file(s) alone`); flaky = rerunAlone(failedFiles); }
		tests = applyFlaky(tests, flaky);
		if (flaky.length) { const { logTiming } = await import("./test-run.mjs"); logTiming(flaky.map(name => ({ name, ms: 0, ok: true, flaky: true }))); }
	} else { try { flaky = JSON.parse(readFileSync(resultFile, "utf8")).flaky ?? []; } catch {} tests = applyFlaky(tests, flaky); }
	const m = measure(cov, tests, cfg);
	if (fromAt < 0) rmSync(join(dir, "v8"), { recursive: true, force: true }); // hundreds of MB; the numbers are in last.json
	const { problems, notes } = check(m, tests, cfg);
	const knownFail = tests.filter(t => t.status === "fail" && listed(cfg.known_failures, t)).length;
	console.log(`tests     ${m.tests} (floor ${cfg.tests}): ${m.pass} pass, ${m.fail} fail (${knownFail} known), ${m.skip} skipped`);
	console.log(`coverage  ${m.coverage}% of lines (floor ${cfg.coverage}%)`);
	for (const [name, a] of Object.entries(m.areas)) {
		console.log(`area      ${name} ${a.pct}% (floor ${cfg.areas[name].coverage}%, ${a.files} files)`);
		for (const [p, pct] of Object.entries(a.by_path)) console.log(`            ${pct === null ? "  n/a" : String(pct).padStart(5) + "%"}  ${p}`);
	}
	for (const n of notes) console.log(`note      ${n}`);
	if (flaky.length) console.log(`flaky     ${flaky.length} file(s) failed in the run, passed alone: ${flaky.join(", ")}`);
	for (const p of problems) console.log(`✗ ${p}`);
	const ok = !problems.length;
	mkdirSync(join(resultFile, ".."), { recursive: true });
	writeFileSync(resultFile, JSON.stringify({ at: new Date().toISOString(), ok, tests: m.tests, pass: m.pass, fail: m.fail, known_fail: knownFail, skip: m.skip, coverage: m.coverage, flaky,
		files: new Set(tests.map(t => t.file).filter(Boolean)).size, failed: [...new Set(tests.filter(t => t.status === "fail" && !listed(cfg.known_failures, t)).map(t => t.file))],
		areas: m.areas, problems, seconds: Math.round((Date.now() - t0) / 1000) }, null, "\t") + "\n");
	if (raise) {
		const next = raised(cfg, m, tests);
		if (JSON.stringify(next) !== JSON.stringify(cfg)) { writeFileSync(RATCHET_FILE, JSON.stringify(next, null, "\t") + "\n"); console.log(`raised    tests/ratchet.json: coverage ${cfg.coverage} -> ${next.coverage}, tests ${cfg.tests} -> ${next.tests}`); }
		else console.log("raised    nothing: no number is higher than its floor");
	}
	console.log(ok ? "ratchet OK" : `ratchet RED: ${problems.length} problem(s)`);
	process.exit(ok ? 0 : 1);
}
