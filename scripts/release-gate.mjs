// When live may move. brook 2026-12-25 ("every merge live at once"): a merge is built on the next tick; merges during a build go
// together into the next one. brook 2026-12-14: at load 30-36 on 10 cores two healthy releases were rolled back on a hub
// timeout, so nothing flips (or is judged by the watch) while the machine is overloaded.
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
