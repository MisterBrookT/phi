// The side-effect half of otty-reconcile: ask Otty for its panes; and the run file each Pi writes.
import { quietly } from "../../core/stale.ts";
import { execFile } from "node:child_process";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseOttyPanes, reconcile } from "./otty-reconcile.ts";

const phiRunDir = () => join(homedir(), ".phi", "run");

/** Each Pi writes ~/.phi/run/<pid>.json with its session id; the release watch and release cleanup read it.
 *  loaded (commit, code fingerprint, loadedAt) says which Phi code this session runs, so auto-reload can be checked;
 *  root is the folder its code loads from (a release under ~/.phi/releases), so a release prune keeps it (scripts/release.mjs). */
export type Loaded = { commit?: string; code: string; loadedAt: number; root?: string };
export function writePidFile(sessionId: string, dir = phiRunDir(), pid = process.pid, loaded?: Loaded) {
  try { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `${pid}.json`), JSON.stringify({ pid, sessionId, ...loaded })); } catch {}
}
export function removePidFile(dir = phiRunDir(), pid = process.pid) { try { unlinkSync(join(dir, `${pid}.json`)); } catch {} }

import { ottyCli } from "../../core/launch.ts";
const run = (cmd: string, args: string[]) => new Promise<string | null>(resolve =>
  execFile(cmd, args, { timeout: 5000, maxBuffer: 4 << 20 }, quietly((err, out) => resolve(err && !out ? null : String(out)))));

export interface OttySyncDeps {
  /** Raw `otty pane list --json` output; null when Otty could not be asked. */
  otty: () => Promise<string | null>;
  now: () => number;
}

export const defaultDeps = (): OttySyncDeps => ({ otty: () => run(ottyCli(), ["pane", "list", "--json"]), now: Date.now });

/** One pass: what to show and which hub ids to drop. brook 11-24: "retire the auto-close service, some sessions just got
 *  removed": it never stops a Pi or closes a pane. */
export async function ottySyncTick(deps: OttySyncDeps, hubIds: string[], missing: Record<string, number>, graceMs = 60_000, connected: (id: string) => boolean = () => false, nameOf: (id: string) => string | undefined = () => undefined) {
  const raw = await deps.otty();
  return reconcile(hubIds, raw === null ? null : parseOttyPanes(raw), deps.now(), missing, graceMs, connected, nameOf);
}
