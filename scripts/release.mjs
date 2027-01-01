#!/usr/bin/env node
// brook 11-24 ("two slots, one stable one, one new one, ensure the new one is fine, then replace"): the Mac side runs a
// release, never the working checkout. ~/.phi/live -> ~/.phi/releases/<sha>; the hub service (process-compose) and every Pi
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
import { existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir, loadavg } from "node:os";
import { basename, dirname, join, relative } from "node:path";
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

/** brook 2026-12-26: a quarantine row (#355, #357) went live and reloaded every session for a list only CI reads. tools 12-26: the
 *  same for tests and docs. True when nothing that moved since the live release is read by it; the next real commit takes it along.
 *  Not in the rule, because live scripts read them: tests/helpers and tests/fixtures (the release check, the smoke session), other
 *  .json files in tests/ (doctor.mjs reads one-owner.json). */
const CI_LISTS = ["tests/quarantine.json", "tests/file-size-baseline.json", "tests/tiers.json"];
const UNREAD = /^(tests\/(?!helpers\/|fixtures\/).+\.mjs|docs\/.+\.md)$/;
export const NO_RELEASE = "changes only tests, docs or lists that CI reads; no release";
export function notReadLive(changed) { return changed.length > 0 && changed.every(f => CI_LISTS.includes(f) || UNREAD.test(f)); }
/** The files that differ between the live release's commit and `sha`; [] (so: release it) when git cannot tell. */
function movedFiles(from, sha) {
  try { return execFileSync("git", ["-C", repo, "diff", "--no-renames", "--name-only", from, sha], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean); } catch { return []; }
}
/** Same packages on both sides: only phi's own commit moved. */
const onlyBaseMoved = (sha, live) => sha.split("+").slice(1).join("+") === live.split("+").slice(1).join("+");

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
/** The branch the Mac follows: config release.follow. Read plainly, as this runs every 15 s. A config that cannot be read throws: a locked Mac must not fall back to main. */
export function followedBranch(home = phiHome) {
  let text; try { text = readFileSync(join(home, "config.json"), "utf8"); } catch (e) { if (e.code === "ENOENT") return "main"; throw e; }
  const { follow = "main" } = JSON.parse(text).release ?? {};
  if (follow !== "main" && follow !== "live") throw Error(`release.follow is "${follow}"; it must be main or live`);
  return follow;
}
/** launchd starts --follow from a fixed clone. One older than the lock always hands over main's head: refuse that. */
export const handedOver = (follow, branch = "main") => follow === branch ? "" : `config release.follow is ${follow}, but the release checkout took ${branch}: it is older than that setting. Run npm run release:install (docs/releases.md); nothing is released until then`;
/** `branch`: main, or live when only published versions run (config release.follow; scripts/publish.mjs). */
export function syncMain({ lsRemote, hasCommit, fetch, branch = "main" }) {
  try {
    const [sha, ref] = lsRemote(`refs/heads/${branch}`).trim().split(/\s+/);
    if (!/^[\da-f]{40}$/.test(sha) || ref !== `refs/heads/${branch}`) throw Error(`Invalid advertised ${branch} commit`);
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
 *  happen on GitHub, so the live release deploys itself. A transport that is off
 *  deploys nothing. brook 12-04: a blocked deploy (gate check timed out twice) left the phone page two merges behind in
 *  silence. Now a failed deploy is retried on later --follow ticks with backoff (DEPLOY_RETRY_MIN x 2^(tries-1)), at most
 *  DEPLOY_TRIES times per sha; after the last one the health runner (check release) puts it on 4u. kv <kv>-deployed = sha, <kv>-deploy-failed = {sha, tries, next}. */
export const DEPLOY_TRIES = 3, DEPLOY_RETRY_MIN = 4;
export function deploySkip({ sha, deployed, failed, now = Date.now() }) {
  if (sha === deployed) return "already deployed";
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

/** Loaded only here, after the release is live, and never throws: the comparison cannot stop a release (tools 2026-12-26). */
async function comparePackage(sha, dir) {
  try { await (await import("./release-compare.mjs")).startCompare({ sha, dir, repoDir: repo, home: phiHome, log }); }
  catch (e) { log(`package comparison did not start: ${e.message}`); }
}

async function followDeploys(sha, dir, prevSha, kv) {
  if (process.env.PHI_RELEASE_HOME && !process.env.PHI_RELEASE_TEST_DEPLOY) return; // a scratch release home (tests, a rehearsal) never deploys the real relay
  try {
    const { packageRoots, settingsPackages } = await import("../plugins/core/installed.ts"), broken = (process.env.PHI_PACKAGES?.split(":").filter(Boolean) ?? settingsPackages()).filter(unreadable);
    // Left out, its pieces would leave the phone page until the next tick.
    if (broken.length) { log(`phone page not compared: cannot read the add-on at ${broken.join(", ")}; trying again at the next tick`); return; }
    const id = withAddons(sha, packageRoots().slice(1));
    for (const d of await transportDeploys(dir)) await followDeploy(d, id, dir, prevSha, kv);
  } catch (e) { log(`phone page not followed: ${e.message.split("\n")[0]}; trying again at the next tick`); }
}
/** An add-on that is installed but broken right now: a link to nothing, or a package.json that does not parse. A folder that is gone is not installed. */
export function unreadable(root) {
  try { if (lstatSync(root).isSymbolicLink() && !existsSync(root)) return true; } catch { return false; }
  const f = join(root, "package.json");
  try { if (existsSync(f)) JSON.parse(readFileSync(f, "utf8")); return false; } catch { return true; }
}
/** What a deploy is made of: phi's release and the release each add-on has live (the folder its link points at). The built
 *  page holds the add-ons' pieces, so an add-on that goes live, or back, is a new deploy to compare too. */
export const withAddons = (sha, roots) => [sha, ...roots.map(r => `${JSON.parse(readFileSync(join(r, "package.json"), "utf8")).name.split("/").pop()}-${basename(realpathSync(r)).slice(0, 8)}`).sort()].join("+");
/** Deploys when the built bundle differs from the one that is live. An unknown bundle on either side deploys. */
export async function followDeploy({ name, script, kv }, sha, dir, prevSha, { kvGet, kvSet, bundle = async () => { try { return await (await import(join(dir, script))).bundleId(); } catch (e) { log(`${name}: bundle not compared: ${e.message}`); return ""; } }, run = spawnSync }) {
  const deployed = kvGet(`${kv}-deployed`, "", phiHome), failed = kvGet(`${kv}-deploy-failed`, "", phiHome);
  if (deploySkip({ sha, deployed, failed })) return;
  const was = kvGet(`${kv}-bundle`, "", phiHome), id = await bundle();
  if (id && id === was) { log(`${name}: ${sha} builds the same page as ${deployed}; not deployed`); kvSet(`${kv}-deployed`, sha, phiHome); return; }
  // The script uploads the router only when a file of it is in this list; an unreadable diff names it, so it is never missed.
  const baseOf = release => String(release).split("+")[0];
  let changed = "";
  try { changed = execFileSync("git", ["-C", repo, "diff", "--name-only", deployed ? `${baseOf(deployed)}..${baseOf(sha)}` : `${prevSha || baseOf(sha) + "~1"}..${baseOf(sha)}`], { encoding: "utf8" }); } catch { changed = "plugins/remote/transports/cloudflare/worker/router/(diff unknown)"; }
  log(`${name}: deployed ${deployed || "unknown"}, ${sha} changes it; deploying from ${dir}`);
  const r = run(process.execPath, [join(dir, script)], { cwd: dir, stdio: "inherit", timeout: 600_000, env: { ...process.env, PHI_RELAY_CHANGED: changed } });
  if (r.status === 0) { kvSet(`${kv}-deployed`, sha, phiHome); kvSet(`${kv}-deploy-failed`, "", phiHome); log(`${name} deployed for ${sha}`); return; }
  const step = deployFailStep(typeof failed === "object" ? failed : null, sha);
  kvSet(`${kv}-deploy-failed`, step.row, phiHome);
  log(`${name} NOT deployed for ${sha} (try ${step.row.tries} of ${DEPLOY_TRIES})${step.alert ? "; giving up until the next release of phi or an add-on" : `; retry after ${new Date(step.row.next).toLocaleTimeString()}`}`);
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

/** mackit runs the services in live/services.yaml (mackit 2026-12-30). It reads the list again only when a flip, forward or back,
 *  changed the file; what did not change in it keeps running. Never a reason to stop a release: a list that is gone or broken
 *  leaves mackit's last good copy running (it exits 1 and names it). -> what happened, "" when nothing was to do. */
const MACKIT = join(homedir(), ".local/bin/mackit");
export function applyServices(from, to, { mackit = MACKIT, timeout = 200_000 } = {}) {
  const list = dir => { try { return readFileSync(join(dir, "services.yaml"), "utf8"); } catch { return ""; } };
  if (list(from ?? "") === list(to) || !existsSync(mackit)) return "";
  const r = spawnSync(mackit, ["apply"], { encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"] });
  return r.status === 0 ? "mackit applied services.yaml" : `mackit apply failed, the services keep running as they were: ${(r.stderr || r.stdout || r.error?.message || `exit ${r.status}`).trim().slice(-300)}`;
}

/** What every real flip does, forward or back, by hand or by a watch. */
export function afterFlip(from, to) { restartLive(); const said = applyServices(from, to); if (said) log(said); }

/** The watch script for a flip to `dir`: the new release's own (checked by release-check), else the one before.
 *  brook 12-12: it ran from the release before, so #280's 2-checks-in-a-row rule never ran (that release predated it) and
 *  one 5 s timeout under release load rolled back b2ef0919. A watch fix must take effect with the release that ships it. */
export const watcherFor = (dir, cur) => [dir, cur].filter(Boolean).map(d => join(d, "scripts/release-watch.mjs")).find(existsSync);
/** Keep `keep`, every release in use, and the newest few; delete the rest. Only real folders: a link placed by hand stays. */
export async function prune(keep, { dir = releases, inUse = async () => (await import("./release-run-files.mjs")).releasesInUse(dir) } = {}) {
  let used;
  try { used = await inUse(); }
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
    const { mergeToSessionsMedian } = await import("./release-status.ts");
    const m = mergeToSessionsMedian(phiHome);
    if (m.n) log(`merge to all sessions: median ${m.median === null ? "over the watch" : `${Math.round(m.median / 1000)} s`} over the last ${m.n} releases${m.red ? " (red: over 180 s)" : ""}`);
    process.exit(0);
  }
  if (process.argv.includes("--rollback")) {
    const prev = target(prevLink), left = target(live);
    const refused = rollBackTo(phiHome, prev, await import("../plugins/core/phidb.ts"));
    if (refused) { log(`not rolled back: ${refused}; live stays ${basename(target(live) ?? "(none)")}`); process.exit(1); }
    if (!process.env.PHI_RELEASE_HOME) afterFlip(left, prev);
    log(`rolled back: live -> ${basename(prev)}`); process.exit(0);
  }
  const follow = process.argv.includes("--follow");
  let followSha = process.env.PHI_RELEASE_REPO ? process.env.PHI_RELEASE_HEAD : undefined;
  const git = args => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] });
  const hasCommit = sha => { try { return git(["cat-file", "-t", sha]).trim() === "commit"; } catch { return false; } };
  if (follow && followSha && (!/^[\da-f]{40}$/.test(followSha) || !hasCommit(followSha))) throw Error("Invalid release runner head");
  const branch = follow ? followedBranch() : "main";
  if (follow && followSha) { const no = handedOver(branch, process.env.PHI_RELEASE_BRANCH); if (no) { log(no); process.exit(1); } }
  if (follow && !followSha) {
    const { kvGet, kvSet } = await import("../plugins/core/phidb.ts");
    const { err, sha: head } = syncMain({ branch, lsRemote: ref => git(["ls-remote", "origin", ref]), hasCommit, fetch: sha => fetchMainObject(git, sha) });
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
    const r = spawnSync(process.execPath, [join(runner, "scripts/release.mjs"), ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, PHI_RELEASE_REPO: repo, PHI_RELEASE_HEAD: followSha, PHI_RELEASE_BRANCH: branch } });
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
    if (follow && sha === basename(cur ?? "")) await comparePackage(sha, cur);
    // The live release, not the newest commit: after a rollback they differ, and the phone page goes back with the Mac.
    if (follow && cur) await followDeploys(basename(cur), cur, "", { kvGet, kvSet });
    end(0);
  }
  if (follow && cur && onlyBaseMoved(sha, basename(cur)) && notReadLive(movedFiles(basename(cur).split("+")[0], baseSha))) { report(NO_RELEASE); end(0); }
  const lateRow = follow && !process.env.PHI_RELEASE_NO_GATE && kvGet("release-check-late", null, phiHome);
  if (lateRow) {
    const { releaseKnobs } = await import("./release-gate.mjs"), late = lateCheckWait(lateRow, sha, { perCpu: (await releaseKnobs()).loadPerCpu });
    if (late) { report(late); end(0); }
  }
  // Never build or flip while the machine is overloaded (scripts/release-gate.mjs); logged once, not every 15 s tick.
  if (follow && cur && !process.env.PHI_RELEASE_NO_GATE) {
    const { overloaded, releaseKnobs } = await import("./release-gate.mjs"), over = overloaded({ perCpu: (await releaseKnobs()).loadPerCpu });
    if (over) { report(`${over}; retrying next tick`); end(0); }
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
    // pi-x's health plugin (build-scan.ts) reads this row and tells phi.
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
  const liveAt = Date.now(), mergedAt = Number(spawnSync("git", ["log", "-1", "--format=%ct", baseSha], { cwd: repo, encoding: "utf8" }).stdout?.trim()) * 1000 || 0;
  kvDel("release-refusal", phiHome); kvDel("release-check-late", phiHome);
  // tools 12-20: a new hub supervisor (apps/phi-hub, or the first release with it) takes over by exiting the running one;
  // the supervisor is what keeps the hub up, so a guard rolls back by itself if the hub then stops answering.
  if (supChange && !previous) log("hub supervisor changes with this release; no release to roll back to, so hub-guard does not watch it");
  else if (supChange) {
    log("hub supervisor changes with this release: hub-guard watches /api/ping and rolls back if the hub stays down 60 s");
    spawn(process.execPath, [join(dir, "scripts/hub-guard.mjs"), "--previous", previous], { detached: true, stdio: ["ignore", openSync(join(phiHome, "logs/release.log"), "a"), openSync(join(phiHome, "logs/release.log"), "a")] }).unref();
  }
  if (!process.env.PHI_RELEASE_HOME) {
    for (const e of listInPiSettings(pkgs.map(p => p.name))) log(`Pi settings: added package ${e}`);
    if (setPiRetry()) log("Pi settings: network retry budget set");
  }
  if (!process.env.PHI_RELEASE_HOME) try { const { dropStaleRunFiles, logPisWithoutFile } = await import("./release-run-files.mjs"), dropped = dropStaleRunFiles(join(homedir(), ".phi/run")); if (dropped) log(`run files: deleted ${dropped} of processes that are gone`); kvSet("release-no-run-file", logPisWithoutFile(kvGet("release-no-run-file", [], phiHome), { say: log }), phiHome); }
  catch (e) { log(`run files: ${e.message}`); }
  await prune([...new Set([dir, previous, cur])].filter(Boolean));
  // phi-perf 12-20: binaries of releases no longer on disk, and the cargo build dirs, go too.
  // Not from a scratch release home: the binaries are the live hub's and terminals' (~/.phi/bin, whatever HOME says).
  if (!process.env.PHI_RELEASE_HOME) try { const { pruneBinaries } = await import("../plugins/remote/hub/rust-bin.ts"); const gone = pruneBinaries(readdirSync(releases).map(n => join(releases, n))); if (gone.length) log(`prune: binaries ${gone.join(", ")}`); }
  catch (e) { log(`prune binaries: ${e.message}`); }
  if (!process.env.PHI_RELEASE_HOME) afterFlip(cur, dir);
  log(`live -> ${sha} in ${((Date.now() - t0) / 1000).toFixed(0)} s (rollback to ${previous ? basename(previous) : "none"}: node scripts/release.mjs --rollback)`);
  if (before && cur) {
    // Detached (own process group) so launchd's next --follow tick does not end it; it writes to the release log.
    mkdirSync(join(phiHome, "logs"), { recursive: true });
    const out = openSync(join(phiHome, "logs/release.log"), "a");
    const watcher = watcherFor(dir, cur);
    if (watcher) {
      const flipId = watchResult(phiHome, sha, "awaiting stability");
      spawn(process.execPath, [watcher, "--release", dir, ...(previous ? ["--previous", previous] : []), "--before", JSON.stringify(before), ...(mergedAt ? ["--merged", String(mergedAt), "--live", String(liveAt)] : []), "--flip", flipId ?? ""], { detached: true, stdio: ["ignore", out, out] }).unref();
      log(`watching ${sha} for 10 min (${before.length} sessions reporting before the flip)`);
    }
  }
  if (follow) await comparePackage(sha, dir);
  if (follow) await followDeploys(sha, dir, cur ? basename(cur).split("+")[0] : "", { kvGet, kvSet });
  if (follow) recordChecked(phiHome, repo);
}
