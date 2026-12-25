// The release cleanup's note about Pi processes it cannot place (scripts/release.mjs prune).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Live Pi processes without a run file: cleanup cannot know their release, so each is logged once, never waited for.
 *  -> what to remember for the next call. A Pi younger than a minute may not have written its file yet. */
export function logPisWithoutFile(known, { runDir = join(homedir(), ".phi/run"), now = Date.now(), scan = spawnSync, say = console.log } = {}) {
  const r = scan("ps", ["-axo", "pid=,lstart=,comm="], { encoding: "utf8", timeout: 5_000, env: { ...process.env, LC_ALL: "C" } });
  if (r.status !== 0) return known;
  const rows = r.stdout.split("\n").map(l => /^\s*(\d+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(?:.*\/)?pi\s*$/.exec(l)).filter(Boolean);
  const without = rows.filter(([, pid, at]) => now - Date.parse(at) > 60_000 && !existsSync(join(runDir, `${pid}.json`))).map(([, pid, at]) => `${pid} since ${at}`);
  for (const p of without) if (!known.includes(p)) say(`prune: pi ${p} has no run file, so its release folder may be deleted`);
  return without;
}
