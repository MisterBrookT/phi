// The side-effect half of otty-reconcile: ask Otty and ps, apply the result, kill sure orphans and log them.
import { quietly } from "../../core/stale.ts";
import { execFile } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseOttyPanes, reconcile, type OttyPiPane, type PaneState } from "./otty-reconcile.ts";

const phiRunDir = () => join(homedir(), ".phi", "run");

/** Each Pi writes ~/.phi/run/<pid>.json with its session id, so the hub can map pid → session → Otty pane.
 *  loaded (commit, code fingerprint, loadedAt) says which Phi code this session runs, so auto-reload can be checked;
 *  root is the folder its code loads from (a release under ~/.phi/releases), so a release prune keeps it (scripts/release.mjs). */
export type Loaded = { commit?: string; code: string; loadedAt: number; root?: string };
export function writePidFile(sessionId: string, dir = phiRunDir(), pid = process.pid, loaded?: Loaded) {
  try { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `${pid}.json`), JSON.stringify({ pid, sessionId, ...loaded })); } catch {}
}
export function removePidFile(dir = phiRunDir(), pid = process.pid) { try { unlinkSync(join(dir, `${pid}.json`)); } catch {} }

export function readPidFiles(dir = phiRunDir()): Map<number, string> {
  const out = new Map<number, string>();
  try {
    for (const f of readdirSync(dir)) {
      if (!/^\d+\.json$/.test(f)) continue;
      try { const j = JSON.parse(readFileSync(join(dir, f), "utf8")); if (j?.sessionId) out.set(Number(j.pid), String(j.sessionId)); } catch {}
    }
  } catch {}
  return out;
}

import { ottyCli } from "../../core/launch.ts";
const run = (cmd: string, args: string[]) => new Promise<string | null>(resolve =>
  execFile(cmd, args, { timeout: 5000, maxBuffer: 4 << 20 }, quietly((err, out) => resolve(err && !out ? null : String(out)))));

export interface OttySyncDeps {
  otty: () => Promise<string | null>;
  ps: () => Promise<string>;
  /** `lsof -nP -iTCP:<port> -sTCP:ESTABLISHED -Fp` output. */
  connections: () => Promise<string>;
  pidSessions: () => Map<number, string>;
  /** Seconds since the session's JSONL last changed. */
  idleSec: (sessionId: string) => number | undefined;
  kill: (pid: number) => void;
  log: (line: string) => void;
  now: () => number;
  /** Raw `otty pane list --json` rows and pane text; closePane closes a pane (tab with one pane). Optional. */
  capture?: (paneId: string) => Promise<string>;
  closePane?: (paneId: string) => Promise<void>;
}

export function defaultDeps(port: number, sessionsDir = join(homedir(), ".pi", "agent", "sessions")): OttySyncDeps {
  const logDir = join(homedir(), ".phi", "logs");
  return {
    otty: () => run(ottyCli(), ["pane", "list", "--json"]),
    capture: async id => (await run(ottyCli(), ["pane", "capture", id])) ?? "",
    closePane: async id => { await run(ottyCli(), ["pane", "close", id, "--force", "-y"]); },
    ps: async () => (await run("ps", ["-Ao", "pid=,ppid=,etime=,command="])) ?? "",
    connections: async () => (await run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:ESTABLISHED", "-Fp"])) ?? "",
    pidSessions: () => readPidFiles(),
    idleSec: sid => {
      try {
        let newest = 0;
        for (const d of readdirSync(sessionsDir)) for (const f of readdirSync(join(sessionsDir, d))) if (f.endsWith(`_${sid}.jsonl`)) newest = Math.max(newest, statSync(join(sessionsDir, d, f)).mtimeMs);
        return newest ? (Date.now() - newest) / 1000 : undefined;
      } catch { return undefined; }
    },
    kill: pid => process.kill(pid, "SIGTERM"),
    log: line => { try { mkdirSync(logDir, { recursive: true }); appendFileSync(join(logDir, "orphan-pi.log"), line + "\n"); } catch {} },
    now: Date.now,
  };
}


/** One pass. Returns hub ids to drop; never kills the hub's own pid, a child pi, or an unmapped one. */
export async function ottySyncTick(deps: OttySyncDeps, hubIds: string[], missing: Record<string, number>, protect: Set<number>, graceMs = 60_000, connected: (id: string) => boolean = () => false, nameOf: (id: string) => string | undefined = () => undefined) {
  const raw = await deps.otty();
  const panes = raw === null ? null : parseOttyPanes(raw);
  const r = reconcile(hubIds, panes, deps.now(), missing, graceMs, connected, nameOf);
  // brook 11-24: "retire the auto-close service, some sessions just got removed". The sync never kills a Pi or closes a
  // pane on its own any more (it used to kill idle >24 h orphans and close tabs whose Pi had exited).
  void panes;
  return { ...r, killed: [] as number[], closed: [] as string[] };
}

