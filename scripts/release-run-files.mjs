// What the release cleanup (scripts/release.mjs prune) must know about running processes. Loaded when it runs: release.mjs itself starts
// from an old checkout and needs no other file until it has fetched the new code.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, normalize } from "node:path";
import { dropStaleRunFiles, runFiles } from "../plugins/core/run-files.ts";
export { dropStaleRunFiles };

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

/** Release folders a running process still loads code from. brook 12-12: a6458ab3 was pruned while a long-running pi
 *  ran from it; its next subagent start failed (ERR_MODULE_NOT_FOUND). A pi session holds no file of its release open
 *  (Node reads a module and closes it), so lsof alone misses it: each session's pid file (~/.phi/run/<pid>.json,
 *  plugins/remote/session/run-file.ts) names its code root, and lsof adds any process with a release file or cwd open (hub, cover). */
export function releasesInUse(dir, { runDir = join(homedir(), ".phi/run"), processes = {}, scan = spawnSync } = {}) {
  const prefix = dir.replace(/\/$/, "") + "/", used = new Set();
  const add = path => { if (path.startsWith(prefix)) used.add(prefix + path.slice(prefix.length).split("/")[0]); };
  for (const root of sessionRoots(runDir, processes)) add(root);
  for (const path of lsofPaths(scan)) add(path);
  return used;
}
function* sessionRoots(runDir, processes) {
  readdirSync(runDir); // a folder that cannot be read must stop the cleanup
  for (const { pid, file, record } of runFiles(runDir, processes)) {
    if (record?.pid !== pid || typeof record.root !== "string" || !record.root.startsWith("/")) throw Error(`unknown release root: ${basename(file)}`);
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
