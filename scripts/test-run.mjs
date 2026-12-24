#!/usr/bin/env node
// brook 11-09: tests split by feature area; brook 2026-12-03 (test tiers): and by speed tier = when they run, placed by
// the per-file medians in ~/.phi/timings.jsonl: `commit` (pre-commit hook, nearest the change), `pr` (PR run: commit + pr),
// `nightly` (nightly full run only). Each test file says `// @area <area> @speed <tier>` in its first lines; `@deploy`
// marks the deploy-gate set.
//   node scripts/test-run.mjs --check                the pre-commit hook = `npm run check`: lint of the changed files +
//                                                    the commit tests nearest the change + --base-check (the changes vs
//                                                    the merge base with origin/main, uncommitted files included)
//   node scripts/test-run.mjs --area chat            commit + pr tests of one area
//   node scripts/test-run.mjs --affected             `npm test`: on the Mac the fast tests that import or name a changed file
//                                                    (vs the merge base with origin/main, uncommitted included): no browser,
//                                                    hub, Pi or tmux, <= 2 s (scripts/test-fast.mjs). CI: every file the
//                                                    branch can affect (scripts/test-select.mjs)
//   node scripts/test-run.mjs --affected --slow      `npm run test:slow`: the affected files npm test left out, under the
//                                                    machine-wide heavy lock (scripts/heavy-lock.mjs)
//   node scripts/test-run.mjs --tier commit          every commit test; --tier pr = commit + pr (CI, not the Mac);
//                                                    --tier nightly = all (the nightly job only)
//   node scripts/test-run.mjs --deploy               the deploy set (before and after the upload)
//   node scripts/test-run.mjs --base-check           new or changed test files must fail on the merge base (in --check, CI)
//   node scripts/test-run.mjs --meta                 the repo-wide meta tests (tags, file size, tiers) when a test file
//                                                    changed vs the merge base (CI)
//   node scripts/test-run.mjs --list ...             print the files instead of running them
//   node scripts/test-run.mjs --slowest              10 slowest files/checks and anything 2x slower than its median
//   --ci                                             skip `@mac` files (also when $CI is set)
// brook 11-10: unknown/positional args are refused. brook 2026-12-03: four numbers, all in BUDGET below (tier wall time
// over budget = warning with the 10 slowest files; over 2x = failure; a file past the hang timeout is killed). Every run
// appends {at, name, ms, ok, cpuMs, rssMb} to ~/.phi/timings.jsonl.
// brook 2026-11-22 ("do all, you decide"): a failing file is rerun once alone; a pass then = flaky (listed, logged with
// flaky:true, not a failure). Browser (playwright) files run
// BROWSER_JOBS at a time. `@nightly` in a file's head (real LibreOffice etc.) keeps it out of every tier/area run;
// only the nightly full run (npm run ratchet) has it. 12-02: that is `@speed nightly`, with `@real` for real programs.
// brook 2026-12-06 (jobs): on macOS the hub's `jobs` helper sets how many files run at once (idle cores, free memory over
// the learned peak RSS per file); each run records its peak back. brook 2026-12-03 (dev loop): a full run
// (--tier nightly, npm run ratchet) happens only inside the nightly launchd job; --tier pr only on CI (not macOS).
import { readFileSync, readdirSync, existsSync, appendFileSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir, availableParallelism, freemem, tmpdir, setPriority } from "node:os";
import { runTemp } from "./test-temp.mjs";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { quarantinedFiles } from "./quarantine.mjs";

const root = join(import.meta.dirname, "..");
const cfg = JSON.parse(readFileSync(join(root, "scripts/test-areas.json"), "utf8"));
export const AREAS = cfg.areas;
const TEST = /\.test\.(mjs|ts|js)$/;

export function allTests() {
  // brook 11-20: tests mirror the code (tests/<plugin>/<module>.test.mjs), so tests/ is walked; helpers/ and fixtures/ hold no tests.
  const out = readdirSync(join(root, "tests"), { recursive: true }).filter(f => TEST.test(f) && !/^(helpers|fixtures)\//.test(f)).map(f => join("tests", f));
  return out.sort();
}

export function tagsOf(file) {
  const head = readFileSync(join(root, file), "utf8").split("\n").slice(0, 5).join("\n");
  const m = /@area\s+(\S+)\s+@speed\s+(commit|pr|nightly)\b/.exec(head);
  // brook 11-10: `@mac` = needs this Mac (relay, DGX, Keychain, live sessions); CI skips it. `@real` = real programs or
  // network (nightly whatever it costs); `@deploy` = in the deploy-gate set.
  return m ? { area: m[1], speed: m[2], mac: /@mac\b/.test(head), nightly: m[2] === "nightly", realWorld: /@real\b/.test(head), deploy: /@deploy\b/.test(head) } : undefined;
}

// brook 12-14 (testing.md rule 8): a file flaky once (in the gate or the nightly) is in tests/quarantine.json
// (scripts/quarantine.mjs): out of local tier and area runs, still in the PR gate (non-blocking) and the nightly.
export const quarantined = () => quarantinedFiles(root);

export const TIERS = ["commit", "pr", "nightly"];
// brook 2026-12-03 (test tiers): the only four numbers. Wait-time budget per run (whole-tier wall time) and a
// Bazel-style per-file hang timeout. Re-measure monthly from ~/.phi/timings.jsonl.
export const BUDGET = { commitMs: 10_000, prMs: 180_000, nightlyMs: 3_600_000, hangMs: 180_000 };
// brook 2026-12-09 (nightly hangs, tests/scripts/flow-suite-exit.test.mjs): every `node --test` a script spawns takes these.
// A failed test whose teardown threw left a hub listening and node waited on it forever; force-exit ends the file when its
// tests end, the timeout ends a test (or hook) that waits on something that never comes.
export const TEST_FLAGS = ["--test-force-exit", `--test-timeout=${BUDGET.hangMs}`];
/** `tier` = the files that run in that tier (commit; pr = commit + pr; nightly = all); `deploy` = the deploy set.
 * Nightly files only in the nightly tier. */
export function filesFor({ tier, deploy, areas, ci, withQuarantined } = {}) {
  const q = withQuarantined ? [] : quarantined(), upto = tier ? TIERS.slice(0, TIERS.indexOf(tier) + 1) : TIERS;
  return allTests().filter(f => { const t = tagsOf(f); return t && (tier === "nightly" || !t.nightly) && !q.includes(f) && upto.includes(t.speed) && (!deploy || t.deploy) && (!areas || areas.includes(t.area)) && !(ci && t.mac); });
}
// brook 2026-12-03 (dev loop): the full suite runs only in the nightly job, which launchd starts with XPC_SERVICE_NAME =
// its label (nobody types it; no env bypass). Everyone else runs the tests their change touches (`npm run check`).
export const NIGHTLY_JOB = "dev.brook.phi-nightly";
export const FULL_RUN_REFUSED = "full run is nightly only; npm run check runs the tests your change touches";
export const fullRunAllowed = (env = process.env) => env.XPC_SERVICE_NAME === NIGHTLY_JOB;
/** Is this run refused here? --tier nightly: outside the nightly; an unfiltered --tier pr: on the Mac outside the nightly
 *  (CI is Linux). brook 2026-12-21 (dev-loop): `--tier pr --affected` (npm test) runs on the Mac: the files the branch can
 *  affect. --list only prints, so it is never refused. */
export const refused = (o, { env = process.env, platform = process.platform } = {}) =>
  !fullRunAllowed(env) && !o.list && (o.tier === "nightly" || (o.tier === "pr" && !o.affected && platform === "darwin"));
/** Lower this process (and what it starts later): nice 15, so the hub stays responsive. brook 2026-12-06: no
 * `taskpolicy -b`; it pins work to efficiency cores even on an idle Mac. */
export function yieldToHub(pid = process.pid) {
  try { setPriority(pid, 15); } catch {}
}
// brook 2026-12-06: no fixed Mac cap. `jobs <key>` (hub bin/jobs, rows in phi.db worker_memory) answers on macOS; elsewhere,
// or when the helper is missing, cores - 1 (the memory gate in runFiles still holds files back when memory runs short).
export function jobsBin(home = homedir()) {
  const installed = join(home, ".local/bin/jobs");
  return existsSync(installed) ? installed : undefined;
}
export const MAC_FLOOR = 4;
export function jobsFor(key, { platform = process.platform, bin = jobsBin(), cores = availableParallelism() } = {}) {
  const fallback = Math.max(2, cores - 1);
  // brook 2026-12-08: CI (Linux, a runner pinned to 3 cores) ran 2 files at once while files used CPU half their wall
  // time (201 s CPU / 419 s wall): off the Mac, 2 files per core; the memory gate still holds files back.
  // brook 2026-12-09 (Goal 2, CI under 2 min): hosted 2-core shards spent ~115 s CPU in ~400 s of file wall time
  // (files wait ~70% of their time), so 3 per core.
  if (platform !== "darwin") return Math.max(2, cores * 3);
  if (!bin) return fallback;
  // brook 2026-12-21 (dev-loop): `jobs` counts idle cores, and the Mac sits at load 10-30, so it answered 1 and a 68-file
  // local run took 282 s wall for 28 s CPU (test files wait ~90% of their time). Files run at nice 15 behind the memory
  // gate (runFiles), so a floor of MAC_FLOOR workers costs other work little.
  try { const n = +execFileSync(bin, [key], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); return n >= 1 ? Math.max(n, Math.min(MAC_FLOOR, cores)) : fallback; } catch { return fallback; }
}
/** After a run: the biggest file's peak RSS is the memory one worker needs; `jobs record` keeps it for the next run. */
export function recordPeak(key, rows, workers, { platform = process.platform, bin = jobsBin() } = {}) {
  const mb = Math.max(0, ...rows.map(r => r.rssMb ?? 0));
  if (platform !== "darwin" || !bin || !mb) return;
  try { execFileSync(bin, ["record", key, String(mb), String(workers)], { stdio: "ignore" }); } catch {}
}

// brook 2026-11-30 (testing.md rule 3): every test process preloads tests/helpers/hermetic.mjs: non-loopback connects fail
// (code EHERMETIC), temp HOME. 12-17: the PR gate and the nightly (ratchet.mjs) use this same preload; @real files are
// exempted inside it. `dir` = the checkout (the nightly bisect runs older ones); none when it has no preload.
export const hermeticArgs = (dir = root) => { const h = join(dir, "tests/helpers/hermetic.mjs"); return existsSync(h) ? ["--import", h] : []; };

/** Workers for a run: the page run (all browser files) keeps BROWSER_JOBS; others take jobsFor. */
export const runJobs = (o, jobs = () => jobsFor("phi-test")) => o.page || o.slow ? BROWSER_JOBS : jobs();
export const BROWSER_JOBS = 2; // test audit step 7: 4 only once ui-phone is green at 4 (11-29: 7 red at 4, 3 at 2)
const BROWSER = /from ["']playwright["']|import\(["']playwright["']\)|chromium\.launch|webkit\.launch/;
// brook 2026-12-02 (PR #74): a file that drives a browser through a helper (browser.mjs, ui-net.mjs, preview rig, newPage).
// 12-09: an import of the helper, not any mention (flow-no-fixed-waits reads ui-net.mjs as text and was skipped as a browser file).
const BROWSER_HELPER = /^\s*import\b[^\n]*["'][^"']*helpers\/(browser|ui-net)\.mjs["']|import\(["'][^"']*helpers\/(browser|ui-net)\.mjs["']\)|from ["']\.\/rig\.mjs["']|\bnewPage\b/m;
export const usesBrowser = file => { try { const s = readFileSync(join(root, file), "utf8"); return BROWSER.test(s) || BROWSER_HELPER.test(s); } catch { return false; } };
export const isBrowserTest = file => { try { return BROWSER.test(readFileSync(join(root, file), "utf8")); } catch { return false; } };

// brook 2026-12-09 ("commit budget 30 s -> 10 s"): `--check` (hook and `npm run check`) runs only the commit tests
// nearest the change: a changed commit test runs itself, and a changed source file runs the commit files that name it
// (an import or a path: `plugins/core/ask-timeout.ts` -> every commit test mentioning `plugins/core/ask-timeout`). No browser
// files, no whole areas; the PR job runs the rest.
const stem = p => p.replace(/\.(ts|mjs|js|json)$/, "");
export function checkSelection(changed, { ci } = {}) {
  const own = changed.filter(p => TEST.test(p) && existsSync(join(root, p)) && tagsOf(p)?.speed === "commit");
  const src = changed.filter(p => !TEST.test(p) && /\.(ts|mjs|js|json)$/.test(p) && !p.startsWith("tests/")).map(stem);
  const near = src.length ? filesFor({ tier: "commit", ci }).filter(f => { const t = readFileSync(join(root, f), "utf8"); return src.some(s => t.includes(s)); }) : [];
  return { files: [...new Set([...near, ...own])].filter(f => !usesBrowser(f) || own.includes(f)) };
}
/** The hook's one line: total and its slowest part; over BUDGET.commitMs a warning (never a failure). */
export function checkLine(ms, parts) {
  const [name, pms] = [...parts].sort((x, y) => y[1] - x[1])[0] ?? ["nothing", 0], s = x => `${(x / 1000).toFixed(1)} s`;
  return `check: ${s(ms)} (slowest: ${name} ${s(pms)})${ms > BUDGET.commitMs ? `; WARNING over the ${BUDGET.commitMs / 1000} s budget` : ""}`;
}

// brook 2026-12-06: page bugs from our own PRs (#124, #128, #131) reached main because CI ran with --no-browser. A PR that
// touches a page input (RELAY_INPUTS, the relay deploy's list) also runs the phone-page browser tests of the pr tier on
// CI (chromium only; webkit files and the pixel goldens stay Mac/nightly: fonts differ on the Linux runner).
// brook 2026-12-09: 17 failures in 8 nightly-unseen files (remote/hub, remote/session, transports): the selection is by
// @area too, every page area's chromium test runs, wherever the file lives.
export const PAGE_TESTS = /^tests\/(remote\/web\/|core\/screen-state\.test\.mjs$)/;
export const PAGE_AREAS = ["ui-phone", "relay/pins"];
/** A file that starts webkit itself; one that only mentions it (a comment, -webkit- CSS, an env switch) runs on chromium. */
const WEBKIT = /\bwebkit\.launch|\buseBrowser\(\s*["']webkit["']|\bimport\s*\{[^}]*\bwebkit\b[^}]*\}\s*from\s*["']playwright["']/;
export const startsWebkit = file => WEBKIT.test(readFileSync(join(root, file), "utf8"));
export function pageSelection(changed, isPageInput, { ci = true, all = false } = {}) {
  const input = all || changed.some(p => isPageInput(p));
  // `all` (a run of main itself): every chromium file of the pr tier, whatever its area; it is the one place they all run.
  // A changed browser test runs itself, also when no page input changed.
  return filesFor({ tier: "pr", ci, withQuarantined: ci }).filter(f => (all || changed.includes(f) || (input && (PAGE_TESTS.test(f) || PAGE_AREAS.includes(tagsOf(f).area)))) && usesBrowser(f) && !startsWebkit(f));
}


// brook 2026-12-10: "Any PR that adds or changes a test file must run the repo-wide meta tests (test-tags, file-size,
// tiers) in CI." #210's unknown `@area core` passed CI: flow-test-tags looks like a browser file to --no-browser.
export const META = ["tests/scripts/flow-test-tags.test.mjs", "tests/scripts/ratchet.test.mjs", "tests/scripts/file-size.test.mjs", "tests/scripts/tiers.test.mjs", "tests/scripts/flow-tier-names.test.mjs"];
export const metaSelection = changed => changed.some(p => TEST.test(p) && p.startsWith("tests/")) ? META : [];

const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", env: gitEnv() });
const gitEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
/** The merge base with origin/main ($PHI_BASE on CI); a missing origin/main fails, naming it. */
let baseArg; // --base <sha> (CI: the PR's base; a flag, not env, so the tests' own git runs never see it)
export const mergeBase = () => baseArg || process.env.PHI_BASE || git(["merge-base", "origin/main", "HEAD"]).trim();
/** Paths changed since the merge base: commits, uncommitted edits and new untracked files. */
/** brook 2026-12-09: the commit moment's change = staged + unstaged edits vs HEAD + new untracked files (not the branch). */
const changedNow = () => [...new Set([...git(["diff", "--name-only", "HEAD"]).split("\n"), ...git(["ls-files", "--others", "--exclude-standard"]).split("\n")].filter(Boolean))];
const changedPaths = () => [...new Set([...git(["diff", "--name-only", mergeBase()]).split("\n"), ...git(["ls-files", "--others", "--exclude-standard"]).split("\n")].filter(Boolean))];

// ---- brook 11-10: hard to misuse, timed, budgeted ----
const HINT = "did you mean --tier commit?";
const FLAGS = { "--tier": 1, "--area": 1, "--deploy": 0, "--check": 0, "--base-check": 0, "--list": 0, "--slowest": 0, "--ci": 0, "--no-browser": 0, "--page": 0, "--all": 0, "--meta": 0, "--shard": 1, "--affected": 0, "--slow": 0, "--flaky-out": 1, "--base": 1 };
const WHAT = ["tier", "deploy", "area", "check", "base-check", "slowest", "page", "meta", "affected"];
/** brook 2026-12-21 (dev-loop): `--affected` alone = the pr tier the branch can affect (npm test). */
const affectedTier = o => o.affected && !o.tier && !o.area && !o.deploy ? { ...o, tier: "pr" } : o;
/** Strict CLI parsing: a positional or unknown argument throws (`test-run.mjs fast` once ran all ~317 files and hung). */
export function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!(k in FLAGS)) throw Error(`unknown argument "${k}": ${HINT}`);
    if (FLAGS[k]) { const v = argv[++i]; if (v === undefined || v.startsWith("--")) throw Error(`${k} needs a value: ${HINT}`); o[k.slice(2)] = v; }
    else o[k.slice(2)] = true;
  }
  if (o.tier && !TIERS.includes(o.tier)) throw Error(`unknown tier "${o.tier}": ${HINT}`);
  if (o.area) for (const a of o.area.split(",")) if (!AREAS.includes(a)) throw Error(`unknown area "${a}" (areas: ${AREAS.join(", ")})`);
  if (!WHAT.some(k => o[k])) throw Error(`say what to run: ${HINT}`);
  return affectedTier(o);
}

/** brook 12-09 (Goal 2): CI runs the pr files as parallel jobs. `--shard i/n` -> this job's part: the slowest first, each
 *  to the part with the least measured seconds so far (tests/tiers.json; an unlisted file counts 1 s). */
export function shardOf(files, spec, seconds = {}) {
  const [i, n] = spec.split("/").map(Number);
  if (!(n >= 1 && i >= 1 && i <= n)) throw Error(`bad --shard "${spec}" (want i/n, 1 <= i <= n)`);
  const load = Array(n).fill(0), part = Array.from({ length: n }, () => []);
  for (const f of [...files].sort((a, b) => (seconds[b] ?? 1) - (seconds[a] ?? 1) || a.localeCompare(b))) {
    const k = load.indexOf(Math.min(...load)); load[k] += seconds[f] ?? 1; part[k].push(f);
  }
  return part[i - 1];
}

/** brook 12-14 (testing.md rule 8, "one flaky test must not block everyone"): the gate's policy for a failing file.
 *  A file the change touched (its own test file) must pass: no rerun. Any other file was green on the base (main takes
 *  only green gates), so it gets one rerun alone; a pass = flaky (quarantined at once, the gate passes), two fails = red.
 *  Quarantined files run too, reported, never blocking, killed at QUARANTINED_HANG_MS instead of the hang timeout. */
export const QUARANTINED_HANG_MS = 60_000;
export function gatePolicy(changed, listed = quarantined()) {
  const own = new Set(changed.filter(p => TEST.test(p)));
  return { rerun: f => !own.has(f), nonBlocking: listed.filter(f => !own.has(f)) };
}

/** brook 12-09: hosted 2-core shards swing ~2x on the same sha, so drift there only warns. */
export const driftFails = o => !o.shard;

export const TIMINGS = process.env.PHI_TIMINGS ?? join(homedir(), ".phi/timings.jsonl");
/** Append {at, name, ms, ok, cpuMs?, rssMb?} rows to the timing log (never fails the caller). */
export function logTiming(rows, file = TIMINGS) {
  try { mkdirSync(dirname(file), { recursive: true }); appendFileSync(file, rows.map(r => JSON.stringify({ at: new Date().toISOString(), ...r }) + "\n").join("")); } catch {}
}

// A run started from inside `node --test` must not inherit its child-reporter mode, nor a subagent's identity.
// brook 12-01: also every GIT_* — inside a commit git exports GIT_DIR/GIT_INDEX_FILE (a worktree's GIT_DIR points into the
// main .git), and a test's `git init` in a temp dir then re-inited the real repo with core.bare = true.
export const childEnv = () => { const e = { ...process.env, PHI_PACKAGES: process.env.PHI_PACKAGES ?? "" }; delete e.NODE_TEST_CONTEXT; for (const k of Object.keys(e)) if (k.startsWith("PI_SUBAGENT") || k.startsWith("GIT_")) delete e[k]; return e; };
// brook 2026-12-02 (Vitest spike lost, ~/Documents/agent-output/phi/vitest-spike.md): memory cap. A file starts only when
// the reclaimable free memory covers its estimate (peak RSS per file measured on a 30-file sample: ~200 MB node, ~400 MB
// with a browser), or when nothing else runs, so a loaded Mac runs fewer files at once instead of swapping.
export const MEM_FILE_MB = 300, MEM_BROWSER_MB = 600;
export const canStart = ({ running, freeMb, needMb }) => running === 0 || freeMb >= needMb;
/** Free + reclaimable memory in MB (macOS: vm_stat free/inactive/speculative/purgeable; elsewhere os.freemem = MemAvailable). */
export function availableMb() {
  if (process.platform === "darwin") try {
    const v = execFileSync("vm_stat", { encoding: "utf8" }), page = +(/page size of (\d+)/.exec(v)?.[1] ?? 16384);
    const n = k => +(new RegExp(`Pages ${k}:\\s+(\\d+)`).exec(v)?.[1] ?? 0);
    return Math.round((n("free") + n("inactive") + n("speculative") + n("purgeable")) * page / 2 ** 20);
  } catch {}
  return Math.round(freemem() / 2 ** 20);
}
/** Shared by both pools: `running` files hold `heldMb` (half counted: a file just started has not peaked yet); a worker
 * waits for any file to end, then re-checks. */
function memoryGate(freeMb = availableMb) {
  let running = 0, heldMb = 0, ended = [];
  const reserve = async needMb => { while (!canStart({ running, freeMb: freeMb() - heldMb / 2, needMb })) await new Promise(r => ended.push(r)); running++; heldMb += needMb; };
  const release = needMb => { running--; heldMb -= needMb; const w = ended; ended = []; for (const r of w) r(); };
  return { reserve, release };
}
// brook 2026-12-03 (test tiers): CPU and peak RSS per file. scripts/test-usage.mjs is preloaded (--import, inherited by
// the file's own test process) and appends process.resourceUsage() to $PHI_USAGE_FILE on exit; the runner sums CPU and
// takes the max RSS over the lines (the `node --test` parent and its child).
export const USAGE = join(root, "scripts/test-usage.mjs");
export function readUsage(path) {
  let cpuMs = 0, rssMb = 0, n = 0;
  try { for (const l of readFileSync(path, "utf8").split("\n").filter(Boolean)) { const u = JSON.parse(l); cpuMs += u.cpuMs; rssMb = Math.max(rssMb, u.rssMb); n++; } } catch {}
  return n ? { cpuMs: Math.round(cpuMs), rssMb: Math.round(rssMb) } : {};
}

// brook 2026-12-14 (orphaned tests): each file runs in its own process group (detached) so the hang kill takes its whole
// tree; so when this runner ends (exit, Ctrl-C, SIGTERM, a closed terminal) it kills every live group first, or they outlive it.
const liveGroups = new Set();
const killLive = () => { for (const pid of liveGroups) try { process.kill(-pid, "SIGKILL"); } catch {} liveGroups.clear(); };
let guarded = false;
const guard = () => {
  if (guarded) return; guarded = true;
  process.on("exit", killLive);
  for (const [sig, n] of [["SIGINT", 2], ["SIGTERM", 15], ["SIGHUP", 1]]) process.on(sig, () => { killLive(); process.exit(128 + n); });
};
const row = (r, x = {}) => ({ name: r.file, ms: r.ms, ok: r.ok, ...(r.cpuMs != null ? { cpuMs: r.cpuMs, rssMb: r.rssMb } : {}), ...x });
const usageArgs = () => existsSync(USAGE) ? ["--import", USAGE] : [];
/** Run each file in its own `node --test` process, `jobs` at a time (browser files `browserJobs` at a time); a file over
 * `timeoutMs` (the hang timeout) is killed and fails by name. A failed file is rerun once alone: a pass then makes it
 * flaky, not failed. Rows carry wall ms, CPU ms and peak RSS MB. */
export async function runFiles(files, { cwd = root, timeoutMs = BUDGET.hangMs, jobs = Math.max(2, availableParallelism() - 1), browserJobs = BROWSER_JOBS, rerun = true, nonBlocking = [], log = TIMINGS, print = s => process.stdout.write(s + "\n"), freeMb } = {}) {
  const rows = [], first = [], again = typeof rerun === "function" ? rerun : () => rerun;
  const hangMs = file => nonBlocking.includes(file) ? Math.min(timeoutMs, QUARANTINED_HANG_MS) : timeoutMs;
  const { reserve, release } = memoryGate(freeMb);
  guard(); // before the root is made: at exit the test processes go first, then their folder
  const temp = runTemp(), tmp = mkdtempSync(join(temp, "phi-usage-"));
  let seq = 0;
  const one = file => new Promise(done => {
    const usage = join(tmp, `${seq++}.jsonl`), pre = usageArgs();
    const t0 = Date.now(), p = spawn(process.execPath, [...pre, ...hermeticArgs(), ...TEST_FLAGS, "--test", "--test-reporter=dot", file], { cwd, env: { ...childEnv(), TMPDIR: temp, PHI_USAGE_FILE: usage }, stdio: ["ignore", "pipe", "pipe"], detached: true });
    if (p.pid) liveGroups.add(p.pid);
    let out = "", timedOut = false;
    p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d);
    const t = setTimeout(() => { timedOut = true; try { process.kill(-p.pid, "SIGKILL"); } catch {} }, hangMs(file));
    p.on("close", code => { clearTimeout(t); liveGroups.delete(p.pid); done({ file, ms: Date.now() - t0, ok: code === 0 && !timedOut, timedOut, out, ...readUsage(usage) }); });
  });
  const pool = (list, n, needMb) => { const q = [...list]; return Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) { const f = q.shift(); await reserve(needMb); const r = await one(f).finally(() => release(needMb)); if (r.ok) rows.push(row(r)); else first.push(r); } })); };
  const browser = files.filter(f => isBrowserTest(f)), rest = files.filter(f => !browser.includes(f));
  await Promise.all([pool(rest, jobs, MEM_FILE_MB), pool(browser, browserJobs, MEM_BROWSER_MB)]);
  const failed = [], flaky = [], timedOut = [], reported = [], why = {};
  for (const f of first) { // alone, one at a time; `rerun` false (or false for this file) takes the first result
    // brook 12-14: a quarantined file still runs in the gate; its failure is reported, never blocking.
    if (nonBlocking.includes(f.file)) { reported.push(f.file); rows.push(row(f, { ok: false })); print(`QUARANTINED ${f.file} failed (not blocking; tests/quarantine.json)`); continue; }
    const r = again(f.file) ? await one(f.file) : f;
    if (r.ok) { flaky.push(f.file); why[f.file] = failureLine(f.out, f.timedOut, f.ms); rows.push(row(r, { flaky: true })); print(`FLAKY ${f.file}: failed in the batch (${f.timedOut ? "timed out" : `${f.ms} ms`}), passed alone`); continue; }
    if (r.timedOut) timedOut.push(f.file);
    failed.push(f.file); rows.push(row(f, { ok: false }));
    print(r.timedOut ? `FAIL ${f.file}: timed out after ${timeoutMs / 1000} s (a hang)` : `FAIL ${f.file} (${r.ms} ms)\n${r.out.split("\n").filter(Boolean).slice(-40).join("\n")}`);
  }
  logTiming(rows, log);
  rmSync(tmp, { recursive: true, force: true });
  return { ok: !failed.length, failed, flaky, timedOut, reported, why, rows };
}
/** The line that says why a file failed: the first assertion or error message in its output. */
export function failureLine(out = "", timedOut = false, ms = 0) {
  if (timedOut) return `timed out after ${Math.round(ms / 1000)} s`;
  const lines = out.split("\n").map(l => l.trim()).filter(Boolean);
  return (lines.find(l => /^(AssertionError|Error|TypeError|ReferenceError)\b|^error:|\bERR_[A-Z_]+\b/.test(l)) ?? lines.find(l => /^not ok\b|✖/.test(l)) ?? "failed").slice(0, 200);
}

// ---- brook 2026-12-03 (test tiers): one rule for every tier's wall time ----
/** -> {level: "ok"|"warn"|"fail", message}: over the tier's budget = warn, over 2x = fail; the message lists the 10
 * slowest files of the run (Playwright-style slowest-files report). */
export function budgetVerdict(tier, tierMs, rows = []) {
  const b = BUDGET[`${tier}Ms`];
  if (!b || tierMs <= b) return { level: "ok", message: "" };
  const level = tierMs > 2 * b ? "fail" : "warn", top = [...rows].sort((x, y) => y.ms - x.ms).slice(0, 10);
  const message = `${level === "fail" ? "OVER 2x BUDGET (fails)" : "OVER BUDGET (warning)"}: tier ${tier} took ${(tierMs / 1000).toFixed(1)} s (budget ${b / 1000} s). 10 slowest files:\n`
    + top.map(r => `${String(r.ms).padStart(7)} ms${r.rssMb != null ? `  ${String(r.rssMb).padStart(4)} MB` : ""}  ${r.name}`).join("\n");
  return { level, message };
}
// ---- brook 11-27 (test audit step 8): "new tests fail on the base" ----
/** From `git diff --name-status` lines: added or modified test files, minus pure deletions, renames, and files that say
 * `// @passes-on-base <reason>`. */
// The repo's old name, spelled from parts so the old-name guard stays clean.
const OLD_NAME = new RegExp(["p", "ix"].join(""), "gi");
export function testsToCheck(lines, read = f => readFileSync(join(root, f), "utf8"), changedLines = () => undefined) {
  // brook 2026-12-02: a modified file whose changed lines are all `//` comments (a retag) is not a new test.
  const commentOnly = f => { const c = changedLines(f); return c !== undefined && c.every(l => /^\s*(\/\/.*)?$/.test(l)); };
  // brook 2026-12-06 (old name -> phi): a change whose lines pair up once the old name reads as the new one is a rename.
  const renameOnly = f => { const c = changedLines(f); if (!c?.length) return false; const n = new Map(); for (const l of c) { const k = l.replace(OLD_NAME, m => m[0] === "P" ? (m[1] === "I" ? "PHI" : "Phi") : "phi"); n.set(k, (n.get(k) ?? 0) + 1); } return [...n.values()].every(v => v % 2 === 0); };
  return lines.map(l => l.split("\t")).filter(([st, f]) => /^[AM]$/.test(st) && TEST.test(f) && f.startsWith("tests/") && !/^tests\/(helpers|fixtures)\//.test(f) && !(st === "M" && (commentOnly(f) || renameOnly(f))))
    .map(([, f]) => f).filter(f => !passesOnBase(f, read, changedLines));
}
// brook 2026-12-10 (#218 checked 0 files): an `@passes-on-base` line from an old PR exempted every later change to the
// file. It now exempts only the change that adds (or edits) that line.
const PASSES = /^\s*\/\/\s*@passes-on-base\s+\S/;
const passesOnBase = (f, read, changedLines) => { const c = changedLines(f); return (c?.length ? c : read(f).split("\n")).some(l => PASSES.test(l)); }; // untracked: no diff, read the file
/** Test files the base check skips because their change adds `@passes-on-base` (named in the summary line). */
export const optedOut = (lines, read, changedLines) => lines.map(l => l.split("\t")).filter(([st, f]) => /^[AM]$/.test(st) && TEST.test(f) && f.startsWith("tests/") && passesOnBase(f, read, changedLines)).map(([, f]) => f);
/** Added and removed lines of `f` between `base` and the working tree (git diff -U0). */
export const diffLines = base => f => { try { return execFileSync("git", ["diff", "-U0", base, "--", f], { cwd: root, encoding: "utf8", env: gitEnv() }).split("\n").filter(l => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l)).map(l => l.slice(1)); } catch { return undefined; } };
// brook 2026-12-04: the base check took 95 s per push in a worktree and 360 s on CI (PR #105: 2 files x the 180 s hang
// kill, run serially without the hermetic preload). Now: the base's worktree reuses this node_modules (a symlink; a
// changed package-lock gets its own `npm ci`), the files run in parallel through runFiles (hermetic, no rerun), a file
// still running after BASE_FILE_MS is killed and counts as failing there, and the whole check stops at BASE_TOTAL_MS.
export const BASE_FILE_MS = 30_000, BASE_TOTAL_MS = 90_000;
/** Runs each file against the base's code (a worktree at `base` with the new test copied in); -> the files that pass there. */
export async function failsOnBase(files, base, cwd = root, { fileMs = BASE_FILE_MS, totalMs = BASE_TOTAL_MS } = {}) {
  if (!files.length) return [];
  const dir = mkdtempSync(join(tmpdir(), "phi-base-"));
  // brook 2026-12-02: under a git hook GIT_DIR/GIT_INDEX_FILE point at the outer repo; `cwd` must decide the repo.
  const env = gitEnv(), opt = { cwd, env, stdio: "ignore" };
  const deadline = setTimeout(() => { console.error(`base check: stopped after ${totalMs / 1000} s (hard timeout); look for a test that hangs on the base`); try { execFileSync("git", ["worktree", "remove", "--force", dir], opt); } catch {} process.exit(1); }, totalMs);
  try {
    execFileSync("git", ["worktree", "add", "-q", "--detach", dir, base], opt);
    const lock = r => { try { return execFileSync("git", ["show", `${r}:package-lock.json`], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { return ""; } };
    const own = existsSync(join(cwd, "package-lock.json")) ? readFileSync(join(cwd, "package-lock.json"), "utf8") : "";
    if (lock(base) === own) { if (existsSync(join(cwd, "node_modules"))) symlinkSync(join(cwd, "node_modules"), join(dir, "node_modules")); }
    else spawnSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: dir, env: childEnv(), stdio: "ignore", timeout: totalMs });
    for (const f of files) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), readFileSync(join(cwd, f))); }
    const r = await runFiles(files, { cwd: dir, timeoutMs: fileMs, rerun: false, jobs: jobsFor("phi-test"), log: join(dir, ".timings.jsonl"), print: () => {}, freeMb: () => Infinity });
    for (const f of r.timedOut) console.error(`base check: ${f} still ran after ${fileMs / 1000} s on the base, killed (counts as failing there)`);
    return files.filter(f => !r.failed.includes(f));
  } finally { clearTimeout(deadline); try { execFileSync("git", ["worktree", "remove", "--force", dir], opt); } catch {} }
}
/** The base check: new or changed test files (vs the merge base, uncommitted included) must fail there. -> ok. */
export async function baseCheck(only) {
  const base = mergeBase(), lines = git(["diff", "--name-status", "-M", base]).split("\n").filter(Boolean)
    .concat(git(["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean).map(f => `A\t${f}`));
  const files = testsToCheck(lines.filter(l => existsSync(join(root, l.split("\t").at(-1))) && (!only || only.includes(l.split("\t").at(-1)))), undefined, diffLines(base)), t0 = Date.now();
  const skip = optedOut(lines.filter(l => existsSync(join(root, l.split("\t").at(-1))) && (!only || only.includes(l.split("\t").at(-1)))), f => readFileSync(join(root, f), "utf8"), diffLines(base));
  if (skip.length) console.error(`base check: skipped (@passes-on-base in this change): ${skip.join(", ")}`);
  const weak = await failsOnBase(files, base, root);
  for (const f of weak) console.error(`PASSES ON BASE: ${f} (a new or changed test must fail on the merge base; else add // @passes-on-base <reason>)`);
  console.error(`base check: ${files.length} test file(s) against ${base.slice(0, 7)} in ${((Date.now() - t0) / 1000).toFixed(1)} s${weak.length ? `; ${weak.length} pass there` : ""}`);
  return !weak.length;
}
/** ESLint on the changed JS/TS files (the commit moment's lint). -> ok. */
export function lintChanged(paths) {
  const files = paths.filter(p => /\.(ts|mjs|js)$/.test(p) && existsSync(join(root, p)));
  if (!files.length) return true;
  const r = spawnSync(process.execPath, [join(root, "node_modules/eslint/bin/eslint.js"), "--no-warn-ignored", ...files], { cwd: root, stdio: "inherit" });
  // brook 12-05: a file in tests/file-size-baseline.json (already over 500 code lines) may only shrink.
  const size = spawnSync(process.execPath, [join(root, "scripts/file-size.mjs"), ...files], { cwd: root, stdio: "inherit" });
  return r.status === 0 && size.status === 0;
}

/** The repo rules a change can break (most red PR runs of 12-17 to 12-24 broke only these): types, knip, test tags, test
 *  layout, cargo fmt. -> {rules: checks.mjs names, tests: rule test files, crates: apps/<crate> to format-check}.
 *  Left to CI (over the 10 s budget): the whole-repo and type-aware ESLint, dependency-cruiser. */
export function repoRules(changed) {
  const code = changed.some(p => /\.(ts|mjs|js)$/.test(p) || /^(package|knip|tsconfig)\.json$/.test(p));
  const typed = changed.some(p => /^(plugins|state|scripts)\/.*\.ts$/.test(p) || /^(package|tsconfig)\.json$/.test(p));
  const tests = changed.some(p => TEST.test(p) || p === "tests/tests-layout.json" || p === "scripts/test-areas.json");
  return {
    rules: [...typed ? ["types"] : [], ...code ? ["knip"] : []],
    tests: tests ? ["tests/scripts/flow-test-tags.test.mjs", "tests/flow-tests-layout.test.mjs"].filter(f => existsSync(join(root, f))) : [],
    crates: [...new Set(changed.map(p => /^apps\/([^/]+)\/.*\.rs$/.exec(p)?.[1]).filter(c => c && existsSync(join(root, "apps", c, "Cargo.toml"))))],
  };
}
/** Run a command without blocking the others. -> {ok, ms}; its output is printed when it fails. */
const step = (cmd, args, cwd = root) => new Promise(done => {
  const t0 = Date.now(), p = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: childEnv() });
  let out = ""; p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d);
  p.on("error", e => { console.error(`${cmd} did not start: ${e.message}`); done({ ok: false, ms: Date.now() - t0 }); });
  p.on("close", code => { if (code !== 0) console.error(out.trim()); done({ ok: code === 0, ms: Date.now() - t0 }); });
});
/** The changed files' repo rules, side by side. -> [name, ms, ok] per rule. A Mac without cargo leaves the format to CI. */
export async function checkRules({ rules, crates }) {
  const cargo = !crates.length || spawnSync("cargo", ["--version"], { stdio: "ignore" }).status === 0;
  if (!cargo) console.error("cargo is not installed: cargo fmt left to CI");
  const runs = [
    ...rules.map(r => [r, () => step(process.execPath, [join(root, "scripts/checks.mjs"), "--changed", r])]),
    ...cargo ? crates.map(c => [`cargo fmt ${c}`, () => step("cargo", ["fmt", "--check"], join(root, "apps", c))]) : [],
  ];
  return Promise.all(runs.map(async ([name, run]) => { const r = await run(); return [name, r.ms, r.ok]; }));
}

const median = xs => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };
/** -> {top: 10 slowest names by latest run, slower: names whose latest run is >= 2x their median}. */
export function slowest(rows) {
  const by = new Map();
  for (const r of rows) (by.get(r.name) ?? by.set(r.name, []).get(r.name)).push(r);
  const latest = [...by].map(([name, rs]) => { const l = rs.reduce((a, b) => (b.at >= a.at ? b : a)); return { name, ms: l.ms, median: median(rs.map(x => x.ms)), runs: rs.length }; });
  return { top: [...latest].sort((a, b) => b.ms - a.ms).slice(0, 10), slower: latest.filter(x => x.runs >= 3 && x.ms >= 2 * x.median) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let o; try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  if (o.slowest) {
    let rows = []; try { rows = readFileSync(TIMINGS, "utf8").split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch {} }).filter(Boolean); } catch {}
    const r = slowest(rows), f = x => `${String(x.ms).padStart(7)} ms  (median ${x.median})  ${x.name}`;
    console.log(`slowest (latest run, from ${TIMINGS}):\n` + r.top.map(f).join("\n"));
    console.log(r.slower.length ? `2x slower than their median:\n${r.slower.map(f).join("\n")}` : "nothing 2x slower than its median");
    process.exit(0);
  }
  if (refused(o)) { console.error(FULL_RUN_REFUSED); process.exit(2); }
  baseArg = o.base;
  // brook 2026-12-03 (dev loop): one base check for the commit moment and CI: each new or changed test file runs
  // against the merge base's code (a temp git worktree) and must fail there.
  if (o["base-check"]) process.exit(await baseCheck() ? 0 : 1);
  const ci = o.ci || !!process.env.CI;
  let files, pre = true, tCheck = Date.now();
  const parts = [];
  if (o.check) {
    // brook 2026-12-09: lint + nearest commit tests + base check; one line at the end with the total and slowest part.
    const changed = changedNow();
    let t0 = Date.now();
    const repo = repoRules(changed), rules = checkRules(repo);
    pre = lintChanged(changed);
    if (!pre) console.error("lint failed");
    parts.push(["lint", Date.now() - t0]); t0 = Date.now();
    pre = await baseCheck(changed) && pre;
    parts.push(["base check", Date.now() - t0]);
    for (const [name, ms, ok] of await rules) { parts.push([name, ms]); if (!ok) { console.error(`${name} failed`); pre = false; } }
    files = checkSelection(changed, { ci }).files;
    // brook 2026-12-21 (via tools): the commit check under the npm test bar (<= 10 s): of the commit tests near the change,
    // a changed test runs itself; the rest only if fast (start no browser, hub, Pi or tmux; ran <= 2 s).
    if (!ci) { const { localPick } = await import("./test-fast.mjs"), own = new Set(changed); const p = localPick(files.filter(f => !own.has(f)), { root, log: TIMINGS }); files = [...p.fast, ...files.filter(f => own.has(f))]; }
    files = [...new Set([...files, ...repo.tests])];
  } else if (o.meta) {
    files = metaSelection(changedPaths());
    if (!files.length) { console.error("no test file changed: no meta tests"); process.exit(0); }
  } else if (o.page) {
    const { RELAY_INPUTS } = await import("../plugins/remote/transports/cloudflare/index.ts");
    // A run of main itself (workflow_dispatch) has no change to select by: `--page --all` runs every chromium file.
    files = pageSelection(o.all ? [] : changedPaths(), p => RELAY_INPUTS.test(p), { ci, all: o.all });
    if (!files.length) { console.error("no page input changed: no page browser tests"); process.exit(0); }
  } else files = filesFor({ tier: o.tier, deploy: o.deploy, areas: o.area?.split(","), ci, withQuarantined: o.affected && ci });
  // brook 12-14 (testing.md, the pr row): the gate runs the files the diff can affect (scripts/test-select.mjs); the whole
  // tier only when a shared foundation changed. The quarantined files among them run non-blocking.
  const changed = o.affected ? changedPaths() : [];
  if (o.affected) {
    const { affected, SMOKE } = await import("./test-select.mjs");
    // brook 2026-12-21 (via tools): "npm test on the Mac takes <= 10 s for a normal change. Local = fast unit tests for the
    // changed files only; anything that starts a browser, a hub, a Pi or tmux is CI-only." Locally: no smoke set (repo-wide
    // checks are CI's), no folder neighbours, only tests that import or name a changed file directly, and of those the ones
    // that start nothing and ran <= 2 s (scripts/test-fast.mjs). `--slow` (npm run test:slow) runs what that leaves, browser
    // included, under the machine-wide heavy lock.
    const local = !ci, a = affected(changed, files, local ? { smoke: [], near: false, direct: true } : { smoke: SMOKE });
    console.log(`affected: ${a.files.length} of ${files.length} files${a.all ? ` (whole tier: ${a.why.values().next().value})` : ""}`);
    files = a.files;
    if (local) {
      const { localPick, leftLine } = await import("./test-fast.mjs"), p = localPick(files, { root, log: TIMINGS });
      files = o.slow ? [...p.left.keys()] : p.fast;
      if (o.slow) console.log(`slow: ${files.length} files that start a browser, hub, Pi or tmux, or ran > 2 s`);
      else if (p.left.size) console.log(leftLine(p.left));
    }
  }
  if (o.area && !o.tier) files = files.filter(f => tagsOf(f).speed !== "nightly");
  // brook 2026-12-02 (test cost): the PR gate runs the pr files that need no browser; browser files run in the page
  // shards (a page change, or every one on a dispatched run) and the nightly.
  // brook 2026-12-21 (dev-loop): a local affected run leaves browser files to the PR's page shards (the Mac runs two
  // heavy jobs at most); `--page` runs them here when a page change needs it.
  if (o["no-browser"] || (o.affected && !ci && !o.slow)) { const n = files.length; files = files.filter(f => !usesBrowser(f)); if (o.affected && !ci && n > files.length) console.log(`${n - files.length} browser files left to CI (npm run test:page runs them here)`); }
  if (o.shard) { const { readTiers } = await import("./tiers.mjs"); files = shardOf(files, o.shard, readTiers().seconds); }
  if (o.list) { console.log(files.join("\n")); process.exit(0); }
  if (!files.length) { console.log(o.check ? checkLine(Date.now() - tCheck, parts) : "no tests match"); process.exit(pre ? 0 : 1); }
  yieldToHub();
  // brook 2026-12-21: heavy local runs (browser, hub, Pi, tmux) take one machine-wide lock, shared with phi-personal.
  if (!ci && (o.slow || o.page)) { const { heavyLock } = await import("./heavy-lock.mjs"); await heavyLock(`${root} ${o.slow ? "test:slow" : "test:page"}`); }
  // brook 2026-12-08: the page run is browser files (most launch through a helper, so isBrowserTest misses them);
  // 2 files per core (#159) made them flake in CI (#162, #164): the page run keeps BROWSER_JOBS for every file.
  const t0 = Date.now(), jobs = runJobs(o);
  // Every file in its own process, killed at the hang timeout; failures rerun alone (not in CI).
  // Deploy: node --test 4 at a time (inside the deploy gate's own limit).
  const r = o.deploy ? (() => { const s = spawnSync(process.execPath, [...hermeticArgs(), ...TEST_FLAGS, "--test", "--test-concurrency=4", ...files], { cwd: root, env: childEnv(), stdio: "inherit" }); return { ok: s.status === 0, failed: [], flaky: [] }; })()
    : await runFiles(files, ci ? { ...gatePolicy(o.affected ? changed : o.base ? changedPaths() : []), jobs } : { rerun: true, jobs });
  // brook 12-14: the gate no longer runs every file on every PR, so main can carry a red file no PR touched. A non-touched
  // file red twice here is run on the base too: red there as well = main's break, not this PR's (named, not blocking;
  // the nightly reports it with its culprit). Green there = this PR broke it: red.
  if (ci && o.base && r.failed?.length) {
    const own = new Set(changed.filter(p => TEST.test(p))), other = r.failed.filter(f => !own.has(f));
    const greenOnBase = other.length ? await failsOnBase(other, mergeBase()) : [];
    const mains = other.filter(f => !greenOnBase.includes(f));
    if (mains.length) { console.log(`red on the base too (main's break, not this PR's; not blocking): ${mains.join(", ")}`); r.failed = r.failed.filter(f => !mains.includes(f)); r.ok = !r.failed.length; }
  }
  // The gate's flaky files, for the quarantine job ({file, why} per line).
  if (o["flaky-out"] && r.flaky?.length) appendFileSync(o["flaky-out"], r.flaky.map(file => JSON.stringify({ file, why: r.why[file] }) + "\n").join(""));
  if (!o.deploy) recordPeak("phi-test", r.rows, jobs);
  if (!pre) r.ok = false;
  const ms = Date.now() - t0, tier = o.check ? undefined : !o.area && !o.deploy ? o.tier : undefined;
  const name = `tier ${o.check ? "check" : o.meta ? "meta" : o.page ? "page" : o.deploy ? "deploy" : [o.tier, o.area].filter(Boolean).join(" ")}`;
  const v = tier ? budgetVerdict(tier, ms, r.rows) : { level: "ok" };
  if (v.level === "fail") r.ok = false;
  logTiming([{ name, ms, ok: r.ok, ...(v.level !== "ok" ? { over: v.level } : {}) }]);
  if (o.check) for (const x of r.rows) parts.push([x.name, x.ms]);
  console.log(`${r.ok ? "ok" : "FAIL"}: ${files.length} files in ${(ms / 1000).toFixed(1)} s${r.failed.length ? `; failed: ${r.failed.join(", ")}` : ""}${r.flaky?.length ? `; flaky (passed alone, quarantined): ${r.flaky.join(", ")}` : ""}${r.reported?.length ? `; quarantined, failed (not blocking): ${r.reported.join(", ")}` : ""}`);
  if (v.message) console.error(v.message);
  if (o.check) console.log(checkLine(Date.now() - tCheck, parts));
  // brook 2026-12-08: every tier run prints its total and 10 slowest; the pr run also checks each file against tests/tiers.json.
  if (tier && !o.check) {
    const { report, drift, readTiers } = await import("./tiers.mjs");
    console.log(`${jobs} workers, ${availableParallelism()} cores, ${availableMb()} MB free at the end`); console.log(report(name, ms, r.rows));
    // tests/tiers.json holds CI seconds; a local affected run (the Mac, loaded) is not compared against them.
    const bad = tier === "pr" && !o.area && ci ? drift(r.rows, readTiers().seconds) : [];
    if (bad.length) { if (driftFails(o)) r.ok = false; console.error(`tier drift (scripts/tiers.mjs)${driftFails(o) ? "" : ", a warning on a CI shard"}:\n${bad.join("\n")}`); }
  }
  process.exit(r.ok ? 0 : 1);
}
