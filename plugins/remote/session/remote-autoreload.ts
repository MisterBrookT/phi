import { quietly } from "../../core/stale.ts";
import { markTurnResume, TURN_RESUME_TEXT } from "../../core/turn-resume.ts";
import { refusedResults } from "./remote-helpers.ts";
import { readConfig } from "../../core/config.ts";
import { isLightFlag, piNodeFlags } from "../../core/launch.ts";
// Detects that Phi code on disk changed since this Pi session loaded it, so a remote session can reload itself.
import { readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Cheap fingerprint of the Phi package's plugins/ files: paths, sizes and mtimes. */
export function phiCodeVersion(root: string): string {
  const parts: string[] = [];
  const walk = (dir: string) => {
    let names: string[];
    try { names = readdirSync(dir).sort(); } catch { return; }
    for (const name of names) {
      const path = join(dir, name);
      try {
        const info = statSync(path);
        if (info.isDirectory()) walk(path);
        else parts.push(`${path}:${info.size}:${info.mtimeMs}`);
      } catch {}
    }
  };
  walk(join(root, "plugins"));
  return parts.join("\n");
}

/** brook 11-24 (two slots): code running from a release (~/.phi/releases/<sha>, via ~/.phi/live) follows the live link,
 *  not the files: a flip of ~/.phi/live to a checked release is the only change that reloads it. Code run from a working
 *  checkout (tests, dev) keeps watching its files. */
export function codeVersion(root: string, live = join(process.env.PHI_RELEASE_HOME ?? join(homedir(), ".phi"), "live")): string {
  if (!/\/releases\/[^/]+$/.test(root)) return phiCodeVersion(root);
  try { return realpathSync(live); } catch { return root; }
}

/** What this Pi really runs, in codeVersion's terms: a release's own folder, not the link's target, which can move while Pi starts. */
export function loadedVersion(root: string): string {
  if (!/\/releases\/[^/]+$/.test(root)) return phiCodeVersion(root);
  try { return realpathSync(root); } catch { return root; }
}

/** When a reload was last asked for in this process (ms), by phi or by pi-x's update plugin: a restart loads the newest of both, so
 *  the other one does not ask as well. It counts for 2 min, because an in-place reload keeps it in memory. */
export const RELOAD_ASKED = Symbol.for("pi.reload-asked");
const ASKED_MS = 120_000;
const notes = globalThis as { [RELOAD_ASKED]?: unknown };
const justAsked = (now: number) => { const at = notes[RELOAD_ASKED]; return typeof at === "number" && now >= at && now - at < ASKED_MS; };
/** "<loaded>\n<target>" of the last reload; the environment survives a restart. A Pi pinned to a folder comes back with the same
 *  pair: it has been tried, so it does not restart again until the target is another one. */
const TRIED_ENV = "PHI_RELOAD_TRIED";

/** config.json knobs reload.afterDeploy (brook 11-09): "idle" (default) reloads when the turn ends, "now" right away even
 *  mid-turn, "off" only by hand. Read on every tick, so a change applies without a restart. */
type ReloadMode = "idle" | "now" | "off";
const reloadMode = (): ReloadMode => readConfig().knobs.reload.afterDeploy;

export interface AutoReloadOptions {
  version: () => string;
  /** The version this Pi runs; defaults to version() now. */
  loaded?: string;
  /** Idle, no question dialog waiting, no background jobs running. */
  ready: () => boolean;
  /** force: reload.afterDeploy "now" (stop a busy turn first). */
  reload: (force: boolean) => void;
  log: (line: string) => void;
  checkMs?: number;
  stableMs?: number;
  /** Defaults to config.json knobs reload.afterDeploy. */
  mode?: () => ReloadMode;
  /** Holds even a "now" reload (brook 11-17: an open question; Stop would cancel it). */
  hold?: () => boolean;
}

/** A release is complete when the link moves: look on every heartbeat (8 s) and reload 15 s later. A checkout's files are read
 *  less often and must be quiet for 2 min. */
export const reloadTiming = (root: string) => /\/releases\/[^/]+$/.test(root) ? { checkMs: 0, stableMs: 15_000 } : { checkMs: 30_000, stableMs: 120_000 };

/** Call tick() on each heartbeat and after the agent settles; it reloads at most once, when the change is stable and Pi is idle. */
export function createAutoReload(options: AutoReloadOptions) {
  const checkMs = options.checkMs ?? 30_000;
  const stableMs = options.stableMs ?? 120_000;
  const loaded = options.loaded ?? options.version();
  const tried = process.env[TRIED_ENV], pair = (target: string) => `${loaded}\n${target}`;
  const nothingNew = (target: string) => target === loaded || tried === pair(target);
  let lastCheck = -Infinity;
  let candidate: string | undefined;
  let since = 0;
  let fired = false;
  const mode = options.mode ?? reloadMode;
  return {
    tick(now = Date.now()) {
      const m = mode();
      if (m === "off") return;
      if (fired || (candidate === undefined && now - lastCheck < checkMs)) return;
      lastCheck = now;
      const current = options.version();
      if (nothingNew(current)) { candidate = undefined; return; }
      if (current !== candidate) { candidate = current; since = now; return; }
      if (now - since < stableMs || (m === "idle" && !options.ready()) || options.hold?.() || justAsked(now)) return;
      fired = true;
      notes[RELOAD_ASKED] = now;
      process.env[TRIED_ENV] = pair(current);
      options.log(`autoreload: Phi code changed on disk; reloading ${m === "now" ? "now (reload.afterDeploy=now)" : "idle session"}`);
      options.reload(m === "now");
    },
  };
}

/** argv for a fresh pi on `session`: the pi script plus the session (model, name, cwd live in it) and an optional first prompt.
 *  Launch flags and a launch prompt are dropped: they already ran once. */
export function restartArgs(argv: readonly string[], session: string, prompt?: string): string[] {
  return [argv[1]!, "--session", session, ...(prompt ? [prompt] : [])];
}

/** Running from a release that ~/.phi/live no longer points at (and execve exists): reload by restartProcess. A session
 *  with background jobs or helpers still reloads in place (a quit would stop them). */
export const movedRelease = (root: string) => /\/releases\/[^/]+$/.test(root) && codeVersion(root) !== root && typeof process.execve === "function";

/** brook 12-06 (OOM): Node never frees an ESM module, so each in-process reload onto a new release (a new
 *  ~/.phi/releases/<sha> path) kept one more copy of pi + every plugin; the 4u pi held 46 (2.5 GB heap) and died.
 *  A fresh process (execve: same pid, terminal and Otty pane) loads the new release once. */
/** The fresh process's argv: node's own flags carry over, plus Phi's heap limits (launch.ts PI_NODE_FLAGS) a Pi started
 *  before them lacks, so every live Pi gets the lean heap at its next reload onto a new release. */
export const restartArgv = (args: string[], execPath = process.execPath, execArgv: readonly string[] = process.execArgv) => {
  // Light history names a file of a release: a Pi that has it keeps it, by the current path.
  const kept = execArgv.filter(a => !isLightFlag(a));
  const has = (flag: string) => kept.some(a => a.startsWith(flag.split("=")[0] + "="));
  return [execPath, ...kept, ...piNodeFlags(kept.length < execArgv.length || undefined).filter(f => isLightFlag(f) || !has(f)), ...args];
};
/** pi-subagents delivers a result only to the owner id of the Pi that started the run. A restart keeps the pid, so the old
 *  owner looks alive and a result that finished just before it would never arrive: the id goes along, for this pid only. The
 *  subagents plugin reads it, and only that: it also tells it to wake the parent. phi loads first and must leave it there. */
const OWNER = Symbol.for("pi-subagents.completion-owner-id"), OWNER_ENV = "PI_SUBAGENT_OWNER";
const owned = globalThis as { [OWNER]?: string };
/** Name saved results pi-subagents refuses silently, once it has looked at them itself. */
export function logRefusedResults(ctx: { hasUI: boolean; sessionManager: { getSessionFile?(): string | undefined } }, log: (line: string) => void, waitMs = 15_000): void {
  if (!ctx.hasUI) return;
  setTimeout(quietly(() => {
    const ids = refusedResults(ctx.sessionManager.getSessionFile?.(), owned[OWNER]);
    if (ids.length) log(`subagent result not delivered, its owner id is not this session's: ${ids.join(", ")}`);
  }), waitMs).unref();
}
export function restartProcess(ctx: { shutdown(): void }, args: string[]): void {
  const env = { ...process.env };
  delete env.PHI_RESTARTING;
  const id = owned[OWNER];
  if (id) env[OWNER_ENV] = `${process.pid}:${id}`;
  process.once("exit", quietly(() => process.execve!(process.execPath, restartArgv(args), env)));
  process.env.PHI_RESTARTING = "1";
  ctx.shutdown();
}

/** The /rc reload action. By hand, a working session asks brook to wait. From autoreload with reload.afterDeploy "now"
 *  (force), it stops the turn, waits for idle, then reloads (brook 11-09: "now" reaches a busy session).
 *  `restart` (code moved to a new release): start a fresh process on this session instead of reloading in place. */
export async function runReload(ctx: { sessionManager?: { getSessionId(): string; getSessionFile?(): string | undefined }; isIdle(): boolean; abort(): void; waitForIdle(): Promise<void>; reload(): Promise<void>; shutdown?(): void; ui: { notify(m: string, k?: any): void; getEditorText?(): string } }, force: boolean, o: { restart?: (args: string[]) => void } = {}): Promise<void> {
  let resume = false;
  if (!ctx.isIdle()) {
    if (!force) { ctx.ui.notify("Pi is working. Stop it or wait, then try again.", "warning"); return; }
    ctx.abort();
    await ctx.waitForIdle();
    resume = true;
  }
  stashDraft(ctx.ui);
  const file = ctx.sessionManager?.getSessionFile?.();
  if (o.restart && file) { o.restart(restartArgs(process.argv, file, resume ? TURN_RESUME_TEXT : undefined)); return; }
  // The reloaded session resumes the stopped turn (brook 11-09: "reload should recover the job itself").
  const id = ctx.sessionManager?.getSessionId();
  if (resume && id) markTurnResume(id);
  await ctx.reload();
}

/** brook 12-09 ("after updating, the text in the input box is lost"): reload.afterDeploy "now" reloads even with a
 *  draft in the Mac input box. The draft rides in the environment, which both an in-place reload (same process) and
 *  a restart (execve passes process.env) keep; the next session_start puts it back. */
const DRAFT_ENV = "PHI_RELOAD_DRAFT";
function stashDraft(ui: { getEditorText?(): string } | undefined): void {
  try { const d = ui?.getEditorText?.() ?? ""; if (d.trim()) process.env[DRAFT_ENV] = d; } catch { /* no editor: nothing to keep */ }
}
export function restoreDraft(ui: { getEditorText?(): string; setEditorText?(t: string): void } | undefined): void {
  const d = process.env[DRAFT_ENV];
  if (!d || !ui?.setEditorText) return;
  delete process.env[DRAFT_ENV];
  try { if (!ui.getEditorText?.()?.trim()) ui.setEditorText(d); } catch { /* the draft is gone with the editor */ }
}
