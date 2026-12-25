// brook 2026-12-14 ("sessions vanish on my iPad during dev"): 6 releases in ~3 h, two rolled back on a hub timeout while
// the Mac's load was 30-36 on 10 cores. A release flip makes every session reload and the hub hand over, so the Mac is a
// stable channel: while brook is active, live moves at most once per `release.everyMin`; at night it moves freely; an
// urgent commit skips the wait; and nothing flips (or is judged by the watch) while the machine is overloaded.
// release.mjs --follow asks gateWhy() before it builds; "" = go ahead, else the reason (logged once per change).
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { availableParallelism, homedir, loadavg } from "node:os";
import { join } from "node:path";

/** The release knobs (config `release`), defaults filled in. Only this key is read and checked (like release.mjs
 *  releasePackages): the rest of the file names keys of installed packages, unknown to the base alone. */
export async function releaseKnobs() {
	const { configPath, configDefaults } = await import("../plugins/core/config.ts"), { SCHEMA } = await import("../plugins/core/config-schema.ts"), { check, merge } = await import("../plugins/core/config-nodes.ts");
	let raw; try { raw = JSON.parse(readFileSync(configPath(), "utf8")).release; } catch {}
	if (raw !== undefined) check(SCHEMA.fields.release, raw, "release");
	return merge(configDefaults().release, raw);
}

/** "HH:MM" -> minutes after midnight. */
const mins = s => { const [h, m] = String(s).split(":").map(Number); return h * 60 + m; };
/** True when `now` (a Date) is in the window [from, until), which may cross midnight. */
export function inWindow(now, { from, until }) {
	const t = now.getHours() * 60 + now.getMinutes(), a = mins(from), b = mins(until);
	return a <= b ? t >= a && t < b : t >= a || t < b;
}

/** The load guard: the 1-min load average over `perCpu` x CPUs. -> the reason, or "". */
export function overloaded({ load = loadavg()[0], cpus = availableParallelism(), perCpu }) {
	return load > perCpu * cpus ? `load ${load.toFixed(1)} over ${perCpu} x ${cpus} CPUs` : "";
}

/** An urgent change: a commit subject or body, or a merged PR's label or title, with the word `urgent`. */
export const URGENT = /\burgent\b/i;

/** Merges seconds apart share one build: wait until the newest waiting commit is `quietS` old, but never once the oldest
 *  one is over 5 min old, so steady merges cannot hold a release back. A time in the future (clock off) is ignored. */
const QUIET_LIMIT_S = 300;
function notQuiet(now, commits, quietS) {
	const ages = commits.map(t => (now - t) / 1000).filter(s => s >= 0);
	if (!ages.length || Math.min(...ages) >= quietS || Math.max(...ages) > QUIET_LIMIT_S) return "";
	return `main moved ${Math.floor(Math.min(...ages))} s ago; building once it is quiet for ${quietS} s`;
}

/** Why --follow must not flip now, or "". `lastFlipAt` = when live last moved (ms), `activeAt` = brook's last activity (ms),
 *  `commits` = the commit times (ms) of what is not live yet (pendingCommits). */
export function gateWhy({ now = Date.now(), lastFlipAt = 0, activeAt = 0, urgent = false, commits = [], load, cpus, knobs }) {
	const over = overloaded({ load, cpus, perCpu: knobs.loadPerCpu });
	if (over) return `${over}; retrying next tick`;
	if (urgent) return "";
	const moving = notQuiet(now, commits, knobs.quietS);
	if (moving) return moving;
	const date = new Date(now);
	if (inWindow(date, knobs.night)) return "";
	if (now - activeAt > knobs.activeMin * 60_000) return "";
	const next = lastFlipAt + knobs.everyMin * 60_000;
	if (now >= next) return "";
	return `brook is active; live moved at ${new Date(lastFlipAt).toTimeString().slice(0, 5)}, next flip after ${new Date(next).toTimeString().slice(0, 5)} (or at night, or an urgent commit)`;
}

/** Brook's last activity: the newest write to a Pi session file (a turn writes its messages). Subagent artifacts do not count. */
export function lastActivity(dir = join(process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi/agent"), "sessions")) {
	let newest = 0;
	try {
		for (const d of readdirSync(dir, { withFileTypes: true })) {
			if (!d.isDirectory()) continue;
			const sub = join(dir, d.name);
			for (const f of readdirSync(sub)) if (f.endsWith(".jsonl")) { try { newest = Math.max(newest, statSync(join(sub, f)).mtimeMs); } catch {} }
		}
	} catch {}
	return newest;
}

/** Is any change from `liveSha` (exclusive) to `sha` urgent? Commit messages first (a squash merge carries the PR title
 *  and body), then the labels of the merged PRs (gh; a failed gh call is "not urgent"). */
export function isUrgent({ repo, liveSha, sha, ghRepo, gh = args => execFileSync("gh", args, { cwd: repo, encoding: "utf8", timeout: 20_000, stdio: ["ignore", "pipe", "ignore"] }) }) {
	let log = "";
	try { log = execFileSync("git", ["-C", repo, "log", "--format=%H%n%B", liveSha ? `${liveSha}..${sha}` : `-1`, ...(liveSha ? [] : [sha])], { encoding: "utf8", timeout: 20_000 }); } catch { return false; }
	if (URGENT.test(log)) return true;
	const shas = log.split("\n").filter(l => /^[0-9a-f]{40}$/.test(l)).slice(0, 20);
	for (const c of shas) {
		try { const prs = JSON.parse(gh(["pr", "list", "--state", "merged", "--search", c, "--json", "labels,title", ...(ghRepo ? ["-R", ghRepo] : [])]) || "[]"); if (prs.some(p => URGENT.test(p.title ?? "") || (p.labels ?? []).some(l => URGENT.test(l.name ?? "")))) return true; } catch {}
	}
	return false;
}

/** Is anything in the pending release urgent: the base repo's commits, or any package's (brook 12-20 via tools: an urgent
 *  phi-personal PR never opened the gate, since only the base was asked). A release id is `<base>+<name>-<sha8>...`; a
 *  package new since live (no live sha) counts by its newest commit. `ask` is isUrgent (tests pass their own). */
export function isReleaseUrgent({ repo, liveId, baseSha, pkgs = [], ask = isUrgent }) {
	const [liveBase, ...liveParts] = String(liveId ?? "").split("+");
	if (ask({ repo, liveSha: liveBase, sha: baseSha })) return true;
	for (const p of pkgs) {
		const live = liveParts.find(x => x.startsWith(`${p.name}-`))?.slice(p.name.length + 1);
		if (live && p.sha.startsWith(live)) continue;
		if (ask({ repo: p.mirror, liveSha: live, sha: p.sha, ghRepo: p.ghRepo })) return true;
	}
	return false;
}

/** The committer times (ms; a squash merge can carry an older author time) of every commit in the pending release that is
 *  not live yet, in phi and the packages. [] when any cannot be read: an error never makes a release wait. */
export function pendingCommits({ repo, liveId, baseSha, pkgs = [] }) {
	const [liveBase, ...liveParts] = String(liveId ?? "").split("+");
	const times = (dir, live, sha) => execFileSync("git", ["-C", dir, "log", "--format=%ct", ...(live ? [`${live}..${sha}`] : ["-1", sha])], { encoding: "utf8", timeout: 20_000, stdio: ["ignore", "pipe", "ignore"] })
		.split("\n").filter(Boolean).map(t => Number(t) * 1000);
	try {
		return [...times(repo, liveBase, baseSha), ...pkgs.flatMap(p => times(p.mirror, liveParts.find(x => x.startsWith(`${p.name}-`))?.slice(p.name.length + 1), p.sha))];
	} catch { return []; }
}

/** tools 12-20: a release that changes the hub supervisor restarts it (the phone loses the hub ~13 s), so it flips only
 *  in a quiet window, checked right before the flip: no workflow run moving (no ~/.phi/runs file written for `activeMin`),
 *  and brook idle: no Pi session file written for `activeMin`, or, late (`lateFrom` to `until`), no keyboard or mouse for
 *  `hidIdleMin` (agent turns keep the session files busy all evening). -> the reason to hold, or "". */
export function supervisorWindowWhy({ now = Date.now(), activeAt = lastActivity(), runAt = lastRun(), hidIdleS = hidIdle(), activeMin = 30, lateFrom = "23:00", until = "01:00", hidIdleMin = 15 } = {}) {
	if (now - runAt < activeMin * 60_000) return "a workflow run is moving";
	if (now - activeAt >= activeMin * 60_000) return "";
	if (inWindow(new Date(now), { from: lateFrom, until }) && hidIdleS >= hidIdleMin * 60) return "";
	return "brook is active";
}
/** The newest write to a workflow run file (~/.phi/runs/<id>.jsonl, groups.ts). */
export function lastRun(dir = join(process.env.PHI_HOME ?? join(homedir(), ".phi"), "runs")) {
	let newest = 0;
	try { for (const f of readdirSync(dir)) if (f.endsWith(".jsonl")) { try { newest = Math.max(newest, statSync(join(dir, f)).mtimeMs); } catch {} } } catch {}
	return newest;
}
/** Seconds since the last keyboard or mouse input (macOS IOHIDSystem), or 0 when unknown. */
export function hidIdle() {
	try { const m = /"HIDIdleTime" = (\d+)/.exec(execFileSync("ioreg", ["-c", "IOHIDSystem", "-d", "4"], { encoding: "utf8", timeout: 5_000 })); return m ? Number(m[1]) / 1e9 : 0; } catch { return 0; }
}
