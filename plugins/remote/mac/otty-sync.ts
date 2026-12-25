// The side-effect half of otty-reconcile: ask Otty for its panes.
import { quietly } from "../../core/stale.ts";
import { execFile } from "node:child_process";
import { parseOttyPanes, reconcile } from "./otty-reconcile.ts";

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
