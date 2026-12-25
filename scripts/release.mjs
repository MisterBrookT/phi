#!/usr/bin/env node
// brook 11-24 ("two slots, one stable one, one new one, ensure the new one is fine, then replace"): the Mac side runs a
// release, never the working checkout. ~/.phi/live -> ~/.phi/releases/<sha>; the hub service (svkit) and every Pi
// session load Phi from ~/.phi/live. Editing or half-moving files in ~/workspace/tools/phi changes nothing live.
//   node scripts/release.mjs            build a release of HEAD, check the whole chain in it, then flip live to it
//   node scripts/release.mjs --rollback flip live back to the previous release
//   node scripts/release.mjs --status   which release is live
//   node scripts/release.mjs --follow   fetch origin/main; release it when it is not live yet (launchd dev.brook.phi-release, scripts/dev.brook.phi-release.plist, runs this every 15 s;
//                                       one ls-remote, a fetch only when main moved,
//                                       brook 11-25: "whenever code changes, phi updates"). A commit that failed its check
//                                       is remembered and not retried, so a red commit costs one check, not one every 2 min.
// Flip = one atomic symlink rename; the hub supervisor and the sessions' autoreload follow it. A failed check flips
// nothing. The last 3 releases stay on disk for rollback.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir, loadavg } from "node:os";
import { basename, dirname, join, normalize, relative } from "node:path";
import { fileURLToPath } from "node:url";

// PHI_RELEASE_REPO and PHI_RELEASE_HEAD identify the runner's object store and exact advertised commit.
const repo = process.env.PHI_RELEASE_REPO ?? dirname(dirname(fileURLToPath(import.meta.url)));
const phiHome = process.env.PHI_RELEASE_HOME ?? join(homedir(), ".phi");
const releases = join(phiHome, "releases"), live = join(phiHome, "live"), prevLink = join(phiHome, "live.previous");
const log = m => console.log(`[release] ${m}`);
const target = l => { try { return readlinkSync(l); } catch { return undefined; } };

/** Point `link` at `dir` atomically (a temp symlink renamed over it). */
/** Why a release run does nothing, or "" to go ahead. --follow (launchd, every 15 s) checks a red commit once, not forever. */
export function shouldSkip({ sha, live, failed, follow, held }) {
  if (sha === live) return "is already live";
  if (follow && sha === failed) return "failed its check; waiting for a new commit";
  if (follow && sha === held) return "was rolled back; waiting for a new commit";
  return "";
}

/** Which sides of the pair differ from the live one: "phi 1a2b -> 3c4d, personal ...". A refusal names them, so the
 *  break is looked for in what moved. */
export function movedSides(sha, live) {
  const parts = id => Object.fromEntries(String(id).split("+").filter(Boolean).map((x, i) => i ? [x.slice(0, x.lastIndexOf("-")), x.slice(x.lastIndexOf("-") + 1)] : ["phi", x]));
  const was = parts(live), now = parts(sha);
  return Object.keys(now).filter(n => was[n] !== now[n]).map(n => `${n} ${was[n]?.slice(0, 8) ?? "(new)"} -> ${now[n].slice(0, 8)}`).join(", ");
}

/** A check that only ran out of time says nothing about the candidate (tools 2026-12-24: three pairs in a night were refused
 *  with every finished step ok). The same pair is checked again later, on a quiet machine: after 5 and 10 min, then every hour
 *  until it passes, fails or a newer commit replaces it (tools 2026-12-25). `tell`: the third timeout, said once per pair. */
export const CHECK_TRIES = 3, CHECK_RETRY_MIN = 5, CHECK_HOURLY_MIN = 60;
export function lateCheckStep(prev, sha, now = Date.now()) {
  const tries = prev?.sha === sha ? prev.tries + 1 : 1, min = tries < CHECK_TRIES ? CHECK_RETRY_MIN * 2 ** (tries - 1) : CHECK_HOURLY_MIN;
  return { row: { sha, tries, next: now + min * 60_000 }, tell: tries === CHECK_TRIES };
}
/** The step that took longest in a check's output, "name (48.4 s)", or "" when it names none. */
export function slowestStep(out) {
  const done = [...out.matchAll(/^\[[\w-]+\] (?:ok|FAIL) +(.+?) \((?:step took )?([\d.]+) s\)$/gm)].map(m => [m[1].split(": ")[0], m[2]]);
  const open = [...out.matchAll(/(?:: |, )([^:,()]+) \(([\d.]+) s, not finished\)/g)].map(m => [m[1], m[2]]);
  const top = [...done, ...open].sort((a, b) => b[1] - a[1])[0];
  return top ? `${top[0]} (${top[1]} s)` : "";
}
const clock = at => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/** `perCpu` = config release.loadPerCpu, the load no release flips over; a retry wants less than 0.4 of it (0.8 x CPUs). */
export function lateCheckWait(row, sha, { now = Date.now(), load = loadavg()[0], cpus = availableParallelism(), perCpu = 2 } = {}) {
  if (row?.sha !== sha) return "";
  if (now < row.next) return `waiting, next try at ${clock(row.next)} (the check ran out of time, ${row.tries} so far)`;
  return load > 0.4 * perCpu * cpus ? `waiting, next try on a quiet machine (the check ran out of time, ${row.tries} so far)` : "";
}

/** brook 12-02: a dead proxy made `git fetch` fail 860 times in silence and nothing went live for days. Count failures in a row
 *  (kv release-fetch-fails); from FETCH_ALERT_AT on the health runner (plugins/health/runner.ts, check release) puts it on 4u,
 *  and a good fetch resets the count. Returns the new count and whether it reached the alert line now. */
export const FETCH_ALERT_AT = 5;
/** brook 12-09 (Goal 2): launchd starts --follow every 15 s. One `git ls-remote` (a few hundred bytes) asks for origin's
 *  main; only a missing object costs a fetch. Never write the checkout's shared tracking refs. */
export function fetchMainObject(git, sha) {
  if (!/^[\da-f]{40}$/.test(sha)) throw Error("Invalid advertised main commit");
  return git(["fetch", "-q", "--refmap=", "--no-write-fetch-head", "--no-tags", "--no-prune", "--no-auto-maintenance", "origin", sha]);
}
export function syncMain({ lsRemote, hasCommit, fetch }) {
  try {
    const match = /^([\da-f]{40})\s+refs\/heads\/main$/.exec(lsRemote().trim());
    if (!match) throw Error("Invalid advertised main commit");
    const sha = match[1];
    if (hasCommit(sha)) return { sha, fetched: false, err: "" };
    fetch(sha);
    if (!hasCommit(sha)) return { fetched: true, err: "Advertised main commit is unavailable after fetch" };
    return { sha, fetched: true, err: "" };
  } catch (e) { return { fetched: false, err: String(e.stderr || e.message || e).trim().split("\n").pop().slice(0, 200) }; }
}
export function fetchFailStep(prev, ok) {
  const count = ok ? 0 : prev + 1;
  return { count, alert: count === FETCH_ALERT_AT };
}

/** Each enabled transport with a deploy step (config remote.transports; plugins/remote/transports/index.ts) is deployed after
 *  a release when its inputs changed since the sha it last deployed. brook 11-26 ("why didn't it auto deploy?"): merges
 *  happen on GitHub, where the post-commit hook never runs, so the live release deploys itself. A transport that is off
 *  deploys nothing. brook 12-04: a blocked deploy (gate check timed out twice) left the phone page two merges behind in
 *  silence. Now a failed deploy is retried on later --follow ticks with backoff (DEPLOY_RETRY_MIN x 2^(tries-1)), at most
 *  DEPLOY_TRIES times per sha; after the last one the health runner (check release) puts it on 4u. kv <kv>-deployed = sha, <kv>-deploy-failed = {sha, tries, next}. */
export const DEPLOY_TRIES = 3, DEPLOY_RETRY_MIN = 4;
export function deploySkip({ sha, deployed, failed, changed, now = Date.now() }) {
  if (sha === deployed) return "already deployed";
  if (!changed) return "no change since the deployed sha";
  const f = typeof failed === "object" && failed ? failed : failed ? { sha: failed, tries: DEPLOY_TRIES, next: 0 } : null;
  if (f?.sha === sha && f.tries >= DEPLOY_TRIES) return "deploy failed for this sha; waiting for a new commit";
  if (f?.sha === sha && now < f.next) return "deploy failed; waiting to retry";
  return "";
}
/** The kv row after a failed deploy, and whether this was the last try (then the health runner reports it). */
export function deployFailStep(prev, sha, now = Date.now()) {
  const tries = prev?.sha === sha ? prev.tries + 1 : 1;
  return { row: { sha, tries, next: now + DEPLOY_RETRY_MIN * 60_000 * 2 ** (tries - 1) }, alert: tries === DEPLOY_TRIES };
}

/** The deploy steps of the transports enabled in config, from the release's own code (empty = nothing deploys). */
export async function transportDeploys(dir = repo, config) {
  const { enabledDeploys } = await import(join(dir, "plugins/remote/transports/index.ts"));
  return enabledDeploys(config);
}

/** A package's files the phone page loads: its plugins' web.ts and web/ files and what they import, within the package. */
function pageFiles(root) {
  const seen = new Set(), queue = [];
  const plugins = existsSync(join(root, "plugins")) ? readdirSync(join(root, "plugins"), { withFileTypes: true }).filter(e => e.isDirectory() && !e.isSymbolicLink()).map(e => e.name) : [];
  for (const p of plugins) {
    if (existsSync(join(root, "plugins", p, "web.ts"))) queue.push(`plugins/${p}/web.ts`);
    if (existsSync(join(root, "plugins", p, "web"))) for (const f of readdirSync(join(root, "plugins", p, "web"), { recursive: true })) queue.push(`plugins/${p}/web/${f}`);
  }
  while (queue.length) {
    const f = queue.shift(); if (seen.has(f)) continue; seen.add(f);
    let text = ""; try { text = readFileSync(join(root, f), "utf8"); } catch { continue; }
    for (const m of text.matchAll(/(?:from\s*|import\s*\(\s*)["'](\.[^"']+)["']/g)) { const t = normalize(join(dirname(f), m[1])); if (!t.startsWith("..") && !seen.has(t)) queue.push(t); }
  }
  return seen;
}
/** brook 2026-12-21 (dev-loop): every phi-personal change redeployed the relay (~100 s), a phi-anthropic fix too. A package
 *  change counts only when one of its changed files is a page input (`inputs`) or a file the page loads (pageFiles in the
 *  candidate `dir`). Parts are `<name>-<sha>` joined by "+"; the diff comes from the
 *  package's mirror (~/.phi/packages/<name>.git); a diff that cannot be read counts as a change. -> page paths, else []. */
export function packagePageChanges(oldPart, newPart, dir, inputs, { diff = (name, a, b) => execFileSync("git", ["-C", join(phiHome, "packages", `${name}.git`), "diff", "--name-only", a, b], { encoding: "utf8" }).split("\n").filter(Boolean) } = {}) {
  const parse = part => Object.fromEntries(String(part).split("+").filter(Boolean).map(x => { const i = x.lastIndexOf("-"); return [x.slice(0, i), x.slice(i + 1)]; }));
  const was = parse(oldPart), now = parse(newPart), out = [];
  for (const [name, sha] of Object.entries(now)) {
    if (was[name] === sha) continue;
    let files; try { files = was[name] ? diff(name, was[name], sha) : undefined; } catch {}
    if (!files) { out.push(`${name}/(diff unknown)`); continue; }
    const page = pageFiles(join(dir, name));
    out.push(...files.filter(f => inputs.test(f) || page.has(f)).map(f => `${name}/${f}`));
  }
  return out;
}

async function followDeploys(sha, dir, prevSha, kv) {
  if (process.env.PHI_RELEASE_HOME) return; // a scratch release home (tests, a rehearsal) never deploys the real relay
  for (const d of await transportDeploys(dir)) await followDeploy(d, sha, dir, prevSha, kv);
}
async function followDeploy({ name, inputs, script, kv }, sha, dir, prevSha, { kvGet, kvSet }) {
  // brook 11-26: the served /version hash is of the bundled page (types stripped), never equal to a hash of the source,
  // so it redeployed every 2 min. Compare shas instead: kv <kv>-deployed = the sha whose build is live.
  const deployed = kvGet(`${kv}-deployed`, "", phiHome);
  let changed = "";
  // A release id is `<base sha>[+<package>-<sha>...]` (repo split 12-10): the base part is diffed; a changed package part
  // (its web pieces are on the page too) counts as a change.
  const baseOf = id => String(id).split("+")[0], pkgPart = id => String(id).split("+").slice(1).join("+");
  try { changed = execFileSync("git", ["-C", repo, "diff", "--name-only", deployed ? `${baseOf(deployed)}..${baseOf(sha)}` : `${prevSha || baseOf(sha) + "~1"}..${baseOf(sha)}`], { encoding: "utf8" }); } catch { changed = deployed ? "" : "unknown"; }
  if (deployed && pkgPart(deployed) !== pkgPart(sha)) changed += packagePageChanges(pkgPart(deployed), pkgPart(sha), dir, inputs).map(f => `\nplugins/remote/web/(package ${f})`).join("");
  const failed = kvGet(`${kv}-deploy-failed`, "", phiHome);
  const skip = deploySkip({ sha, deployed, failed, changed: !deployed || changed.split("\n").some(f => inputs.test(f)) });
  if (skip) { if (skip.startsWith("no change")) kvSet(`${kv}-deployed`, sha, phiHome); return; }
  log(`${name}: deployed ${deployed || "unknown"}, ${sha} changes it; deploying from ${dir}`);
  const r = spawnSync(process.execPath, [join(dir, script)], { cwd: dir, stdio: "inherit", timeout: 600_000, env: { ...process.env, PHI_RELAY_CHANGED: changed } });
  if (r.status === 0) { kvSet(`${kv}-deployed`, sha, phiHome); kvSet(`${kv}-deploy-failed`, "", phiHome); log(`${name} deployed for ${sha}`); return; }
  const step = deployFailStep(typeof failed === "object" ? failed : null, sha);
  kvSet(`${kv}-deploy-failed`, step.row, phiHome);
  log(`${name} NOT deployed for ${sha} (try ${step.row.tries} of ${DEPLOY_TRIES})${step.alert ? "; giving up until main moves" : `; retry after ${new Date(step.row.next).toLocaleTimeString()}`}`);
}

/** A candidate that failed its check is removed, unless live or live.previous points at it (a manual re-run of a kept
 *  release whose check fails must not break the rollback target). */
export function dropFailed(dir, links = [live, prevLink]) {
  if (links.some(l => target(l) === dir)) { log(`kept ${basename(dir)}: ${links.filter(l => target(l) === dir).map(l => basename(l)).join(", ")} points at it`); return; }
  rmSync(dir, { recursive: true, force: true });
}

export function flip(link, dir) {
  const tmp = `${link}.tmp-${process.pid}`;
  try { rmSync(tmp, { force: true }); } catch {}
  symlinkSync(dir, tmp);
  renameSync(tmp, link);
}

/** Was it rolled back? (kv release-bad: names; release-held: the last one, all that releases before 12-25 wrote.) */
const isBad = (home, name, kvGet) => kvGet("release-bad", [], home).includes(name) || kvGet("release-held", "", home) === name;
/** The newest release still on disk whose 10-min watch passed (kv release-good: names, newest first) and that was never rolled back. */
function goodRelease(home, not, kvGet) {
  return kvGet("release-good", [], home).filter(n => !isBad(home, n, kvGet)).map(n => join(home, "releases", n)).find(d => !not.includes(d) && existsSync(join(d, ".release-ok")));
}
/** The release a flip from `cur` to `dir` can be rolled back to: the last one whose watch passed, however many went live since;
 *  `cur` while there is none; undefined when `cur` was itself rolled back. tools 12-25: six flips in 33 min, most replaced before
 *  their watch ended, so "the one before" was often never proven. */
export function previousFor({ home, cur, dir, stable }, { kvGet, kvSet }) {
  const name = basename(cur);
  if (stable) {
    kvSet("release-good", [name, ...kvGet("release-good", [], home).filter(n => n !== name)].slice(0, 10), home);
    kvSet("release-bad", kvGet("release-bad", [], home).filter(n => n !== name), home);
    if (kvGet("release-held", "", home) === name) kvSet("release-held", "", home);
  }
  return goodRelease(home, [dir], kvGet) ?? (cur !== dir && !isBad(home, name, kvGet) ? cur : undefined);
}
/** live.previous -> `dir`, or no link when there is nothing to roll back to. */
export function setPrevious(home, dir) {
  if (dir) flip(join(home, "live.previous"), dir); else rmSync(join(home, "live.previous"), { force: true });
}
/** Live back to `to`. The release left is never a rollback target again, and is held: --follow waits for a newer commit.
 *  -> "" or why nothing was flipped. */
export function rollBackTo(home, to, { kvGet, kvSet }) {
  const link = join(home, "live"), left = target(link);
  if (!to || !existsSync(to)) return "no previous release to roll back to";
  if (to === left) return `${basename(to)} is live already`;
  if (isBad(home, basename(to), kvGet)) return `${basename(to)} was itself rolled back, and no other release is known to be good`;
  if (left) {
    kvSet("release-bad", [basename(left), ...kvGet("release-bad", [], home).filter(n => n !== basename(left))].slice(0, 20), home);
    kvSet("release-held", basename(left), home);
  }
  flip(link, to); setPrevious(home, goodRelease(home, [to], kvGet));
  return "";
}

/** Finished: checked, or built with its packages and kept for the retry of a check that ran out of time. */
const isBuilt = dir => [".release-ok", ".release-built"].some(f => existsSync(join(dir, f)));

/** A release folder of `sha`: the committed tree (git archive) plus its own dependencies. The checkout's node_modules is
 * cloned (APFS, no extra disk) only when it was installed from the same lockfile; otherwise `npm ci` installs the
 * release's lockfile (brook 12-03: #97 added katex, the checkout lacked it, the release check failed). */
/** brook 12-09 (Goal 2): the live release's tree is tried first (its lockfile rarely changes; the checkout's node_modules
 * is often on another branch's lockfile, which cost an npm ci of ~15 s per release). */
export function build(sha, { repoDir = repo, dir = join(releases, sha), install = npmCi, liveDir = target(live) } = {}) {
  if (isBuilt(dir)) return dir;
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  execFileSync("sh", ["-c", `git -C '${repoDir}' archive ${sha} | tar -x -C '${dir}'`]);
  const nm = [liveDir, repoDir].filter(Boolean).map(d => join(d, "node_modules")).find(n => sameLock(join(n, ".package-lock.json"), join(dir, "package-lock.json")));
  if (nm) { log(`node_modules: clone of ${nm}`); execFileSync("cp", [process.platform === "darwin" ? "-cR" : "-R", nm, join(dir, "node_modules")]); }
  else install(dir);
  writeFileSync(join(dir, "RELEASE"), `${sha}\n`);
  return dir;
}

/** True when the installed tree (npm's node_modules/.package-lock.json) matches the release's lockfile packages. */
export function sameLock(installed, lock) {
  try {
    const a = JSON.parse(readFileSync(installed, "utf8")).packages ?? {};
    const b = JSON.parse(readFileSync(lock, "utf8")).packages ?? {};
    // Optional entries npm skipped on this platform (other OS/CPU bindings) are not in the installed tree.
    const ver = (p) => Object.entries(p).filter(([k, v]) => k.startsWith("node_modules/") && (k in a || !v.optional)).map(([k, v]) => `${k}@${v.version}`).sort().join("\n");
    return ver(a) === ver(b);
  } catch { return false; }
}

/** Standalone packages need no base links. An overlay that supplies a link script must run it successfully. */
export function linkPackageBase(pkg, base) {
  const script = join(pkg, "scripts/link-base.mjs");
  if (existsSync(script)) execFileSync(process.execPath, [script, base], { cwd: pkg, stdio: "inherit" });
}
/** config release.packages: [{name, repo}]. Read before the packages are installed, so only this key is checked (the
 *  whole file names keys of the packages themselves, unknown to the base alone). */
export const releasePackages = async () => {
  const { configPath, configDefaults } = await import("../plugins/core/config.ts"), { SCHEMA } = await import("../plugins/core/config-schema.ts"), { check } = await import("../plugins/core/config-nodes.ts");
  let raw; try { raw = JSON.parse(readFileSync(configPath(), "utf8")).release; } catch {}
  if (raw === undefined) return configDefaults().release.packages;
  check(SCHEMA.fields.release, raw, "release");
  return raw.packages ?? [];
};
export const releaseId = (sha, pkgs = []) => [sha, ...pkgs.map(p => `${p.name}-${p.sha.slice(0, 8)}`)].join("+");

export function packageShas(pkgs, { mirror = name => join(phiHome, "packages", `${name}.git`), git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "pipe"] }) } = {}) {
  return pkgs.map(({ name, repo: url }) => {
    const m = mirror(name);
    if (!existsSync(m)) { mkdirSync(dirname(m), { recursive: true }); git(["clone", "-q", "--bare", url, m]); }
    git(["fetch", "-q", "origin", "+refs/heads/main:refs/heads/main"], m);
    const sha = git(["rev-parse", "--short=12", "main"], m).trim();
    return { name, mirror: m, sha };
  });
}

export function addPackages(dir, pkgs, { install = npmAdd } = {}) {
  for (const p of pkgs) {
    const to = join(dir, p.name);
    rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true });
    execFileSync("sh", ["-c", `git -C '${p.mirror}' archive ${p.sha} | tar -x -C '${to}'`]);
    writeFileSync(join(to, "RELEASE"), `${p.sha}\n`);
    const missing = missingDeps(dir, to);
    if (missing.length) { log(`${p.name}: installing ${missing.map(([n]) => n).join(", ")} (not in the base)`); install(to, missing); }
    linkPackageBase(to, dir);
    // Its own scripts keep their release paths (~/.phi/live/scripts/4u.mjs is a contract other repos call): linked into
    // the release's scripts/ where the base has no file of that name.
    const own = existsSync(join(to, "scripts")) ? readdirSync(join(to, "scripts"), { withFileTypes: true }).filter(e => !e.isSymbolicLink() && e.name !== "link-base.mjs").map(e => e.name) : [];
    if (own.length) mkdirSync(join(dir, "scripts"), { recursive: true });
    for (const f of own) if (!existsSync(join(dir, "scripts", f))) symlinkSync(join(to, "scripts", f), join(dir, "scripts", f));
  }
}
/** brook 12-15: phi-personal #47 added @brooktang/kaji-quota; the base lacks it, so account, image-gen and health failed
 *  to load in every candidate (the upgrade check: "tools gone: generate_image"). -> [name, spec] of the package's
 *  dependencies the base's node_modules lacks (the base itself, its pinned dependency, excluded). */
export function missingDeps(dir, to) {
  let deps = {}, base = "";
  try { deps = JSON.parse(readFileSync(join(to, "package.json"), "utf8")).dependencies ?? {}; } catch {}
  try { base = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name ?? ""; } catch {}
  return Object.entries(deps).filter(([n]) => n !== base && !existsSync(join(dir, "node_modules", n, "package.json")));
}
/** Installs `deps` into <to>/node_modules alone: npm in the package folder would install its whole tree (the base too). */
function npmAdd(to, deps) {
  const tmp = join(to, ".deps");
  rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp); writeFileSync(join(tmp, "package.json"), "{}\n");
  execFileSync("npm", ["install", "--no-save", "--no-package-lock", "--ignore-scripts", "--no-audit", "--no-fund", ...deps.map(([n, s]) => `${n}@${s}`)], { cwd: tmp, stdio: "inherit", timeout: 600_000 });
  renameSync(join(tmp, "node_modules"), join(to, "node_modules"));
  rmSync(tmp, { recursive: true, force: true });
}
/** Pi loads a package listed in its settings.json `packages`: each released package is listed as ~/.phi/live/<name>
 *  (relative to the agent dir, like the base's entry). Adds only what is missing; -> the entries added. */
export function listInPiSettings(names, agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi/agent"), liveDir = live) {
  const f = join(agentDir, "settings.json");
  let s = {}; try { s = JSON.parse(readFileSync(f, "utf8")); } catch {}
  const list = s.packages ?? [], rel = n => relative(agentDir, join(liveDir, n));
  const have = new Set(list.map(p => typeof p === "string" ? p : p?.source));
  const add = names.map(rel).filter(e => !have.has(e));
  if (add.length) writeFileSync(f, JSON.stringify({ ...s, packages: [...list, ...add] }, null, 2) + "\n");
  return add;
}

/** brook 12-19 (net-safety): proxy outages last 20+ min; Pi's default retry (3 tries, ~1 min) let every session die.
 *  ~1 h of retries on network errors, at most 2 min apart (Pi's settings.retry; pi-ai never retries auth or limit errors). */
export const NET_RETRY = { enabled: true, maxRetries: 35, baseDelayMs: 2000, maxAgentDelayMs: 120_000 };
/** Writes NET_RETRY into Pi's settings.json under the values already there (brook's own win). -> whether it wrote. */
export function setPiRetry(agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi/agent")) {
  const f = join(agentDir, "settings.json");
  let s = {}; try { s = JSON.parse(readFileSync(f, "utf8")); } catch {}
  const retry = { ...NET_RETRY, ...s.retry };
  if (JSON.stringify(retry) === JSON.stringify(s.retry)) return false;
  writeFileSync(f, JSON.stringify({ ...s, retry }, null, 2) + "\n");
  return true;
}

function npmCi(dir) {
  execFileSync("npm", ["ci", "--prefer-offline", "--no-audit", "--no-fund", "--ignore-scripts"], { cwd: dir, stdio: "inherit", timeout: 600_000 });
}

/** brook 12-03: launchd jobs that run from ~/.phi/live; a release going live restarts them (nightly and release run from the checkout). */
/** The upgrade check's steps have their own budgets (scripts/upgrade-check.mjs STEP_MS, 225 s summed); this kill is the
 *  backstop above them. A passing check takes 15-60 s. */
export const UPGRADE_CHECK_MS = 240_000;
/** True when the hub supervisor's code differs between two releases: apps/phi-hub's hash (rust-bin.ts), or one has it
 *  and the other not. */
export async function supervisorChanged(from, to) {
  const { crateHash } = await import("../plugins/remote/hub/rust-bin.ts");
  const hash = d => existsSync(join(d, "apps/phi-hub")) ? crateHash(join(d, "apps/phi-hub")) : "none";
  return hash(from) !== hash(to);
}
/** True (and logged once per reason) when a release that restarts the hub supervisor must wait for a quiet window. */
async function holdForSupervisor(sha, report) {
  const { supervisorWindowWhy } = await import("./release-gate.mjs");
  const why = supervisorWindowWhy();
  if (!why) return false;
  report(`it restarts the hub supervisor and ${why}`);
  return true;
}
export const LIVE_SERVICES = ["dev.brook.phi-proactive"];
export function restartLive() {
  const uid = process.getuid?.();
  for (const id of LIVE_SERVICES) {
    const r = spawnSync("launchctl", ["kickstart", "-k", `gui/${uid}/${id}`], { encoding: "utf8", timeout: 30_000 });
    log(r.status === 0 ? `restarted ${id}` : `restart ${id} failed: ${(r.stderr || "").trim()}`);
  }
}

/** The watch script for a flip to `dir`: the new release's own (checked by release-check), else the one before.
 *  brook 12-12: it ran from the release before, so #280's 2-checks-in-a-row rule never ran (that release predated it) and
 *  one 5 s timeout under release load rolled back b2ef0919. A watch fix must take effect with the release that ships it. */
export const watcherFor = (dir, cur) => [dir, cur].filter(Boolean).map(d => join(d, "scripts/release-watch.mjs")).find(existsSync);
/** Release folders a running process still loads code from. brook 12-12: a6458ab3 was pruned while a long-running pi
 *  ran from it; its next subagent start failed (ERR_MODULE_NOT_FOUND). A pi session holds no file of its release open
 *  (Node reads a module and closes it), so lsof alone misses it: each session's pid file (~/.phi/run/<pid>.json,
 *  plugins/remote/session/run-file.ts) names its code root, and lsof adds any process with a release file or cwd open (hub, cover). */
export function releasesInUse(dir = releases, { runDir = join(homedir(), ".phi/run"), alive = pidAlive, startedAt = processStart, scan = spawnSync } = {}) {
  const prefix = dir.replace(/\/$/, "") + "/", used = new Set();
  const add = path => { if (path.startsWith(prefix)) used.add(prefix + path.slice(prefix.length).split("/")[0]); };
  for (const root of sessionRoots(runDir, alive, startedAt)) add(root);
  for (const path of lsofPaths(scan)) add(path);
  return used;
}
function* sessionRoots(runDir, alive, startedAt) {
  for (const file of readdirSync(runDir)) {
    if (!/^\d+\.json$/.test(file)) continue;
    const pid = Number.parseInt(file, 10);
    if (!Number.isSafeInteger(pid) || pid <= 0) throw Error(`invalid session record: ${file}`);
    if (!alive(pid)) continue;
    // macOS reuses pids: a file written well before this process started is a dead session's. No start time = keep it.
    if (statSync(join(runDir, file)).mtimeMs + 60_000 < startedAt(pid)) continue;
    const record = JSON.parse(readFileSync(join(runDir, file), "utf8"));
    if (record?.pid !== pid || typeof record.root !== "string" || !record.root.startsWith("/")) throw Error(`unknown release root: ${file}`);
    yield normalize(record.root);
  }
}
function* lsofPaths(scan) {
  const r = scan("lsof", ["-nP", "-Fn"], { encoding: "utf8", timeout: 30_000, maxBuffer: 256 << 20 });
  if (r.error || r.status !== 0 || r.signal || r.stderr || !r.stdout?.endsWith("\n")) throw Error("incomplete lsof scan");
  yield* parsePaths(r.stdout);
}
// macOS prints a bare "n" for a descriptor without a name; it can hold no release.
function* parsePaths(stdout) {
  let processSeen = false, pathSeen = false;
  for (const line of stdout.slice(0, -1).split("\n")) {
    if (/^p\d+$/.test(line)) { processSeen = true; continue; }
    if (!processSeen || !/^(f.+|n.*)$/.test(line)) throw Error("invalid lsof record");
    if (line.startsWith("n/")) { pathSeen = true; yield line.slice(1); }
  }
  if (!pathSeen) throw Error("no file paths in lsof scan");
}
/** Live Pi processes without a run file: cleanup cannot know their release, so each is logged once, never waited for.
 *  -> what to remember for the next call. A Pi younger than a minute may not have written its file yet. */
export function logPisWithoutFile(known, { runDir = join(homedir(), ".phi/run"), now = Date.now(), scan = spawnSync, say = log } = {}) {
  const r = scan("ps", ["-axo", "pid=,lstart=,comm="], { encoding: "utf8", timeout: 5_000, env: { ...process.env, LC_ALL: "C" } });
  if (r.status !== 0) return known;
  const rows = r.stdout.split("\n").map(l => /^\s*(\d+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(?:.*\/)?pi\s*$/.exec(l)).filter(Boolean);
  const without = rows.filter(([, pid, at]) => now - Date.parse(at) > 60_000 && !existsSync(join(runDir, `${pid}.json`))).map(([, pid, at]) => `${pid} since ${at}`);
  for (const p of without) if (!known.includes(p)) say(`prune: pi ${p} has no run file, so its release folder may be deleted`);
  return without;
}
/** When a process started (ms), or NaN when ps gives no clear answer. */
function processStart(pid) {
  return Date.parse(spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", timeout: 5_000, env: { ...process.env, LC_ALL: "C" } }).stdout);
}
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if (error.code === "ESRCH") return false;
    if (error.code === "EPERM") return true;
    throw error;
  }
}
/** Keep `keep`, every release in use, and the newest few; delete the rest. Only real folders: a link placed by hand stays. */
export function prune(keep, { dir = releases, inUse = () => releasesInUse(dir) } = {}) {
  let used;
  try { used = inUse(); }
  catch (error) { log(`prune skipped: ${error.message}`); return; }
  const dirs = readdirSync(dir).map(n => join(dir, n)).filter(d => !keep.includes(d) && lstatSync(d).isDirectory()).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const d of dirs.slice(Math.max(0, 3 - keep.length))) if (!used.has(d)) rmSync(d, { recursive: true, force: true }); else log(`prune: kept ${basename(d)} (a running process uses it)`);
}

if (import.meta.main) {
  mkdirSync(releases, { recursive: true });
  if (process.argv.includes("--status")) {
    const { releaseStatus } = await import("./release-status.ts");
    const state = releaseStatus(phiHome);
    log(`live: ${state.live || "(none)"} (${state.stability}); previous: ${target(prevLink) ?? "(none)"}`);
    if (state.candidate) log(`candidate: ${state.candidate}: ${state.reason}`);
    if (state.held) log(`rolled back: ${state.held}`);
    process.exit(0);
  }
  if (process.argv.includes("--rollback")) {
    const prev = target(prevLink);
    const refused = rollBackTo(phiHome, prev, await import("../plugins/core/phidb.ts"));
    if (refused) { log(`not rolled back: ${refused}; live stays ${basename(target(live) ?? "(none)")}`); process.exit(1); }
    if (!process.env.PHI_RELEASE_HOME) restartLive();
    log(`rolled back: live -> ${basename(prev)}`); process.exit(0);
  }
  const follow = process.argv.includes("--follow");
  let followSha = process.env.PHI_RELEASE_REPO ? process.env.PHI_RELEASE_HEAD : undefined;
  const git = args => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] });
  const hasCommit = sha => { try { return git(["cat-file", "-t", sha]).trim() === "commit"; } catch { return false; } };
  if (follow && followSha && (!/^[\da-f]{40}$/.test(followSha) || !hasCommit(followSha))) throw Error("Invalid release runner head");
  if (follow && !followSha) {
    const { kvGet, kvSet } = await import("../plugins/core/phidb.ts");
    const { err, sha: head } = syncMain({ lsRemote: () => git(["ls-remote", "origin", "refs/heads/main"]), hasCommit, fetch: sha => fetchMainObject(git, sha) });
    followSha = head;
    const step = fetchFailStep(Number(kvGet("release-fetch-fails", "0", phiHome)) || 0, !err);
    kvSet("release-fetch-fails", String(step.count), phiHome);
    if (err) {
      log(`git fetch failed (${step.count} in a row): ${err}`);
      process.exit(1);
    }
  }
  // 12-12: the checkout is a dev copy (dirty, on a branch, 2 commits behind main on 12-12) and nothing updates it, so its
  // release.mjs ran old code and #271's upgrade check never ran. After the fetch, run origin/main's own scripts: archive
  // them to ~/.phi/release-runner/<sha> (node_modules linked from the checkout) and re-exec from there.
  if (follow && !process.env.PHI_RELEASE_REPO) {
    const main = followSha;
    const runner = join(phiHome, "release-runner", main);
    if (!existsSync(join(runner, "scripts/release.mjs"))) {
      rmSync(runner, { recursive: true, force: true }); mkdirSync(runner, { recursive: true });
      execFileSync("sh", ["-c", `git -C '${repo}' archive ${followSha} | tar -x -C '${runner}'`]);
      if (!existsSync(join(runner, "node_modules")) && existsSync(join(repo, "node_modules"))) symlinkSync(join(repo, "node_modules"), join(runner, "node_modules"));
      for (const d of readdirSync(join(phiHome, "release-runner"))) if (d !== main) rmSync(join(phiHome, "release-runner", d), { recursive: true, force: true });
    }
    const r = spawnSync(process.execPath, [join(runner, "scripts/release.mjs"), ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, PHI_RELEASE_REPO: repo, PHI_RELEASE_HEAD: followSha } });
    process.exit(r.status ?? 1);
  }
  const ref = follow ? followSha : process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : "HEAD";
  const baseSha = execFileSync("git", ["-C", repo, "rev-parse", "--short=12", ref], { encoding: "utf8" }).trim();
  let pkgs = [];
  let pkgRepos = {};
  try {
    const list = await releasePackages();
    pkgRepos = Object.fromEntries(list.map(p => [p.name, p.repo])); pkgs = packageShas(list);
  } catch (e) { log(`packages: ${String(e.stderr || e.message || e).trim().split("\n").pop()}`); process.exit(1); }
  const sha = releaseId(baseSha, pkgs);
  const cur = target(live);
  const { kvGet, kvSet, kvDel } = await import("../plugins/core/phidb.ts");
  const { recordCandidate, recordChecked, watchResult } = await import("./release-status.ts");
  /** A check that ends here did not crash. */
  const end = code => { if (follow) recordChecked(phiHome, repo); process.exit(code); };
  const report = reason => {
    if (recordCandidate(phiHome, basename(cur ?? ""), sha, reason)) log(`candidate ${sha}: ${reason}`);
  };
  const failed = kvGet("release-failed", "", phiHome);
  const skip = shouldSkip({ sha, live: cur ? basename(cur) : "", failed, follow, held: kvGet("release-held", "", phiHome) });
  if (skip) {
    if (!follow) log(`${sha} ${skip}`);
    if (follow) report(skip);
    if (follow && sha === basename(cur ?? "")) await followDeploys(sha, cur, "", { kvGet, kvSet });
    end(0);
  }
  const lateRow = follow && !process.env.PHI_RELEASE_NO_GATE && kvGet("release-check-late", null, phiHome);
  if (lateRow) {
    const { releaseKnobs } = await import("./release-gate.mjs"), late = lateCheckWait(lateRow, sha, { perCpu: (await releaseKnobs()).loadPerCpu });
    if (late) { report(late); end(0); }
  }
  // brook 12-14: the Mac is a stable channel. While brook is active live moves at most once per release.everyMin, at night
  // freely, an urgent change at once; never while the machine is overloaded (scripts/release-gate.mjs). The reason is
  // logged once per change, not every 15 s tick.
  if (follow && cur && !process.env.PHI_RELEASE_NO_GATE) {
    const { gateWhy, isReleaseUrgent, lastActivity, pendingCommits, releaseKnobs } = await import("./release-gate.mjs");
    const knobs = await releaseKnobs();
    // Asked once per sha (gh is a network call; the tick is every 15 s).
    const known = kvGet("release-urgent", {}, phiHome);
    const ghRepo = url => /github\.com[/:]([^/]+\/[^/.]+)/.exec(String(url ?? ""))?.[1];
    const urgent = known?.sha === sha ? !!known.urgent : isReleaseUrgent({ repo, liveId: basename(cur), baseSha, pkgs: pkgs.map(p => ({ ...p, ghRepo: ghRepo(pkgRepos[p.name]) })) });
    if (known?.sha !== sha) kvSet("release-urgent", { sha, urgent }, phiHome);
    let lastFlipAt = Number(kvGet("release-flipped-at", 0, phiHome)) || 0;
    if (!lastFlipAt) try { lastFlipAt = lstatSync(live).mtimeMs; } catch {}
    const why = gateWhy({ lastFlipAt, activeAt: lastActivity(), urgent, commits: pendingCommits({ repo, liveId: basename(cur), baseSha, pkgs }), knobs });
    if (why) { report(why); end(0); }
  }
  // A candidate already built and checked, held for the supervisor window: wait here, no rebuild or recheck per tick.
  const ready = join(releases, sha);
  if (cur && existsSync(join(ready, ".release-ok")) && !process.env.PHI_RELEASE_NO_GATE && await supervisorChanged(cur, ready) && await holdForSupervisor(sha, report)) end(0);
  report("building and checking");
  if (follow) recordChecked(phiHome, repo, sha);
  const t0 = Date.now();
  log(`building ${sha}`);
  const old = kvGet("release-check-late", null, phiHome);
  if (old && old.sha !== sha) { dropFailed(join(releases, old.sha)); kvDel("release-check-late", phiHome); }
  const kept = isBuilt(join(releases, sha));
  if (kept) log(`reusing the finished build of ${sha}`);
  const dir = build(baseSha, { dir: join(releases, sha) });
  if (pkgs.length && !kept) addPackages(dir, pkgs);
  // phi-perf 12-20: the terminal host and the hub supervisor are Rust binaries built from the release's own source (cached
  // by hash in ~/.phi/bin); built here so a crate that does not build fails the release, never the hub's start or a tab.
  log("Rust binaries: build or reuse (phi-term-host, phi-hub)");
  const bins = spawnSync(process.execPath, [join(dir, "scripts/rust-build.mjs")], { cwd: dir, stdio: "inherit", timeout: 900_000 });
  const refuse = reason => {
    const moved = cur && movedSides(sha, basename(cur)), why = moved ? `${reason} (moved: ${moved})` : reason;
    report(`refused: ${why}`);
    kvDel("release-check-late", phiHome);
    kvSet("release-failed", sha, phiHome);
    kvSet("release-refusal", { sha, why, at: Date.now() }, phiHome);
  };
  const { LATE } = await import("./release-check.mjs");
  /** A check that ran out of time: come back for the same pair later, with this build; returns when it was no timeout. */
  const retryLater = (what, r) => {
    if (r.status !== LATE && r.error?.code !== "ETIMEDOUT") return;
    const step = lateCheckStep(kvGet("release-check-late", null, phiHome), sha);
    kvSet("release-check-late", step.row, phiHome);
    writeFileSync(join(dir, ".release-built"), "");
    // pi-x's health plugin hands this row to build-alert.mjs, which tells phi.
    if (step.tell) { const slow = slowestStep(`${r.stdout}\n${r.stderr}`); kvSet("release-refusal", { sha, late: true, why: `${what} ran out of time ${step.row.tries} times${slow ? `; slowest step: ${slow}` : ""}`, at: Date.now() }, phiHome); }
    report(lateCheckWait(step.row, sha));
    log(`${what} of ${sha} ran out of time (try ${step.row.tries}), no verdict on it; next try at ${clock(step.row.next)}; live stays ${cur ? basename(cur) : "(none)"}`);
    end(0);
  };
  if (bins.status !== 0) { refuse("a Rust binary did not build"); log(`NOT released: ${sha}: a Rust binary did not build; live stays ${cur ? basename(cur) : "(none)"}`); dropFailed(dir); end(1); }
  // brook 2026-12-21 (reload-cache): compile the candidate's extensions into jiti's cache now, so neither the checks
  // nor a session reloading onto it after the flip pays it (234 of 584 modules per release; scripts/jiti-warm.mjs).
  if (existsSync(join(dir, "scripts/jiti-warm.mjs"))) { const w = spawnSync("nice", ["-n", "10", process.execPath, join(dir, "scripts/jiti-warm.mjs"), dir], { encoding: "utf8", timeout: 180_000 }); log((w.stdout || w.stderr || `jiti warm: exit ${w.status}`).trim().split("\n").pop()); }
  log(`checking the whole chain in ${sha} (hub -> session -> prompt answered -> phone page)`);
  // PHI_PACKAGES: the candidate's packages are the ones checked (their extensions load, their parts are found), not the Mac's settings.
  const check = spawnSync(process.execPath, [join(dir, "scripts/release-check.mjs")], { cwd: dir, encoding: "utf8", timeout: 120_000, env: { ...process.env, PHI_REMOTE_AUTOSTART: "", PHI_PACKAGES: pkgs.map(p => join(dir, p.name)).join(":") } });
  process.stdout.write(check.stdout ?? ""); process.stderr.write(check.stderr ?? "");
  retryLater("release check", check);
  if (check.status !== 0) { refuse(`release check: ${/\[release-check\] FAIL[: ]+(.+)/.exec(`${check.stdout}\n${check.stderr}`)?.[1] ?? check.error?.message ?? `exit ${check.status}`}`); log(`NOT released: ${sha} failed its check; live stays ${cur ? basename(cur) : "(none)"}`); dropFailed(dir); end(1); }
  // brook 12-12: a release must never break running sessions. A pi on the live release with a background job reloads in
  // place onto the candidate (scripts/upgrade-check.mjs); a lost extension or no PUT after it keeps the candidate out.
  if (cur && existsSync(join(dir, "scripts/upgrade-check.mjs"))) {
    log(`upgrade check: a session on ${basename(cur)} with a job running reloads in place onto ${sha}`);
    const up = spawnSync(process.execPath, [join(dir, "scripts/upgrade-check.mjs"), "--from", cur, "--to", dir], { cwd: dir, encoding: "utf8", timeout: UPGRADE_CHECK_MS });
    process.stdout.write(up.stdout ?? ""); process.stderr.write(up.stderr ?? "");
    // Exit 3 = the check itself broke (pi never got its tool call): not a verdict on the candidate, so it goes live on the
    // whole-chain check. brook 2026-12-21 (dev-loop): the 4u add was refused (4u takes only brook's asks) and 51 broken
    // checks went unseen; kv release-upgrade-broken is read by the health runner's `release` check, which alerts phi.
    if (up.status === 3) {
      const why = /BROKEN: (.*)/.exec(up.stderr ?? "")?.[1] ?? "exit 3";
      log(`upgrade check broken (${why}); not a verdict on ${sha}, releasing on the whole-chain check alone`);
      kvSet("release-upgrade-broken", { sha, why, at: Date.now() }, phiHome);
    } else if (up.status !== 0) {
      retryLater("upgrade check", up);
      const why = /FAIL: (.*)/.exec(up.stderr ?? "")?.[1] ?? (up.error ? String(up.error.message) : `exit ${up.status}`);
      refuse(`upgrade check: ${why}`); log(`NOT released: ${sha} failed its upgrade check (${why}); live stays ${basename(cur)}`);
      dropFailed(dir); end(1);
    } else kvDel("release-upgrade-broken", phiHome);
  }
  writeFileSync(join(dir, ".release-ok"), new Date().toISOString());
  // The sessions reporting just before the flip: the watch after it (scripts/release-watch.mjs) compares against them.
  const { sessionsSnapshot } = await import("./release-watch.mjs");
  const before = process.env.PHI_RELEASE_HOME ? null : await sessionsSnapshot().catch(e => { log(`watch: no session snapshot (${e.message}); not watching`); return null; });
  // tools 12-20: a release that changes the hub supervisor restarts it, so it flips only in a quiet window. Checked again
  // right before the flip (the build and checks take minutes; brook may have come back meanwhile); held = exit, and the
  // next --follow tick tries again (the candidate is built once: the window check comes before any build after that).
  const supChange = cur && !process.env.PHI_RELEASE_HOME && await supervisorChanged(cur, dir);
  if (supChange && !process.env.PHI_RELEASE_NO_GATE && await holdForSupervisor(sha, report)) end(0);
  const { releaseStatus } = await import("./release-status.ts");
  const previous = cur && previousFor({ home: phiHome, cur, dir, stable: releaseStatus(phiHome).stability === "stable" }, { kvGet, kvSet });
  setPrevious(phiHome, previous);
  flip(live, dir);
  kvDel("release-refusal", phiHome); kvDel("release-check-late", phiHome);
  // tools 12-20: a new hub supervisor (apps/phi-hub, or the first release with it) takes over by exiting the running one;
  // the supervisor is what keeps the hub up, so a guard rolls back by itself if the hub then stops answering.
  if (supChange && !previous) log("hub supervisor changes with this release; no release to roll back to, so hub-guard does not watch it");
  else if (supChange) {
    log("hub supervisor changes with this release: hub-guard watches /api/ping and rolls back if the hub stays down 60 s");
    spawn(process.execPath, [join(dir, "scripts/hub-guard.mjs"), "--previous", previous], { detached: true, stdio: ["ignore", openSync(join(phiHome, "logs/release.log"), "a"), openSync(join(phiHome, "logs/release.log"), "a")] }).unref();
  }
  kvSet("release-flipped-at", Date.now(), phiHome);
  if (!process.env.PHI_RELEASE_HOME) {
    for (const e of listInPiSettings(pkgs.map(p => p.name))) log(`Pi settings: added package ${e}`);
    if (setPiRetry()) log("Pi settings: network retry budget set");
  }
  if (!process.env.PHI_RELEASE_HOME) kvSet("release-no-run-file", logPisWithoutFile(kvGet("release-no-run-file", [], phiHome)), phiHome);
  prune([...new Set([dir, previous, cur])].filter(Boolean));
  // phi-perf 12-20: binaries of releases no longer on disk, and the cargo build dirs, go too.
  // Not from a scratch release home: the binaries are the live hub's and terminals' (~/.phi/bin, whatever HOME says).
  if (!process.env.PHI_RELEASE_HOME) try { const { pruneBinaries } = await import("../plugins/remote/hub/rust-bin.ts"); const gone = pruneBinaries(readdirSync(releases).map(n => join(releases, n))); if (gone.length) log(`prune: binaries ${gone.join(", ")}`); }
  catch (e) { log(`prune binaries: ${e.message}`); }
  if (!process.env.PHI_RELEASE_HOME) restartLive();
  log(`live -> ${sha} in ${((Date.now() - t0) / 1000).toFixed(0)} s (rollback to ${previous ? basename(previous) : "none"}: node scripts/release.mjs --rollback)`);
  if (before && cur) {
    // Detached (own process group) so launchd's next --follow tick does not end it; it writes to the release log.
    mkdirSync(join(phiHome, "logs"), { recursive: true });
    const out = openSync(join(phiHome, "logs/release.log"), "a");
    const watcher = watcherFor(dir, cur);
    if (watcher) {
      const flipId = watchResult(phiHome, sha, "awaiting stability");
      spawn(process.execPath, [watcher, "--release", dir, ...(previous ? ["--previous", previous] : []), "--before", JSON.stringify(before), "--flip", flipId ?? ""], { detached: true, stdio: ["ignore", out, out] }).unref();
      log(`watching ${sha} for 10 min (${before.length} sessions reporting before the flip)`);
    }
  }
  if (follow) await followDeploys(sha, dir, cur ? basename(cur).split("+")[0] : "", { kvGet, kvSet });
  if (follow) recordChecked(phiHome, repo);
}
