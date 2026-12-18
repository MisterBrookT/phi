// Start Pi in a terminal tab (Otty, else tmux) or focus an existing tab. Shared by remote and foryou.
import { quietly } from "./stale.ts";
import { execFile, spawn as nodeSpawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, delimiter, join } from "node:path";

/** PHI_REMOTE_AUTOSTART for the new Pi: "1" = remote on (which transports carry it is the hub's config). */
export type RemoteMode = "1";
export interface Launch { command: string; args: string[] }

/** Otty's CLI: on PATH inside Otty shells; background services (launchd, the pill) use the app bundle. */
export const ottyAppCli = "/Applications/Otty.app/Contents/MacOS/otty-cli";

/** Extra Pi arguments for a launch: a fixed session to create or resume, its name, and a first prompt. */
export interface PiArgs { session?: string; prompt?: string; sessionId?: string; name?: string; model?: string; focus?: boolean; skill?: string }

/** The one tmux server Phi starts Pis on (brook 12-18: quitting Otty killed every pi, since each was a child of an Otty
 *  shell). tmux owns the pi; an Otty tab or the Mac app's terminal only attaches, so quitting a terminal kills a client. */
export const PHI_TMUX = "phi";
/** Where a launch runs: tmux socket (tests use their own), session name, per-session env (tmux's server env goes stale). */
export interface TmuxPlace { socket?: string; tmuxName?: string; env?: Record<string, string> }

/** The terminal command that starts Pi in `dir` with remote control already on: always a tmux session on the phi socket;
 *  in Otty the tab's command attaches to it (`new-session -A`), else it starts detached. */
export function launchCommand(dir: string, mode: RemoteMode, otty: boolean | string, pi_: string | PiArgs = {}, window?: string, place: TmuxPlace = {}): Launch {
  const a: PiArgs = typeof pi_ === "string" ? { prompt: pi_ } : pi_;
  const pi = piCommand(mode, a);
  const name = place.tmuxName ?? tmuxName(a);
  const env = Object.entries(place.env ?? {}).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
  // -f /dev/null: no user tmux config; the server runs with SHELL=/bin/sh so PATH reaches pi unchanged (a login fish resets it).
  const tmux = (attach: boolean) => ["-L", place.socket ?? PHI_TMUX, "-f", "/dev/null", "new-session", attach ? "-A" : "-d", "-s", name, "-c", dir, ...env, pi];
  return otty
    // Always a tab in an existing Otty window; never a second Otty process. The tab is only a view of the tmux session.
    ? { command: typeof otty === "string" ? otty : "otty", args: ["tab", "new", ...(window ? ["--window", window] : []), "--cwd", dir, "--command", ["env", "SHELL=/bin/sh", "tmux", ...tmux(true)].map(shellWord).join(" "), ...(a.focus ? [] : ["--no-focus"])] }
    : { command: "tmux", args: tmux(false) };
}
/** `env PHI_REMOTE_AUTOSTART=1 pi ...` with the launch's arguments. */
const piCommand = (mode: RemoteMode, a: PiArgs) => `env PHI_REMOTE_AUTOSTART=${mode} pi${a.session ? ` --session ${shellQuote(a.session)}` : ""}${a.sessionId ? ` --session-id ${shellQuote(a.sessionId)}` : ""}${a.name ? ` --name ${shellQuote(a.name)}` : ""}${a.model ? ` --model ${shellQuote(a.model)}` : ""}${a.skill ? ` --skill ${shellQuote(a.skill)}` : ""}${a.prompt ? ` ${shellQuote(a.prompt)}` : ""}`;
/** A tmux session name: the pi's name, else its id, else a fresh one. tmux forbids "." and ":" in names. */
const tmuxName = (a: PiArgs) => (a.name || a.sessionId || (a.session ? basename(a.session).replace(/\.jsonl$/, "") : `pi-${Date.now().toString(36)}`)).replace(/[.:]/g, "_");
const shellWord = (s: string) => /^[\w@%+=:,./-]+$/.test(s) ? s : shellQuote(s);

/** The Otty CLI this process can run. A service under launchd/svkit has no `otty` on PATH (4u 11-13: the hub's sweep of
 *  dead Pi panes had closed nothing since the hub became a service; every call failed quietly), so it uses the app's own. */
export const ottyCli = () => onPath("otty") ? "otty" : ottyAppCli;
const onPath = (name: string) => (process.env.PATH ?? "").split(delimiter).some(p => p && existsSync(join(p, name)));

export type Spawner = (command: string, args: string[]) => Promise<void>;
const detachedSpawn: Spawner = (command, args) => new Promise((resolve, reject) => {
  const child = nodeSpawn(command, args, { stdio: "ignore", detached: true, env: command === "tmux" ? { ...process.env, SHELL: "/bin/sh" } : process.env });
  child.once("error", reject);
  child.once("exit", quietly(code => code === 0 ? resolve() : reject(Error(`${command} exited with ${code}`))));
  child.unref();
});

/** POSIX single-quote, so a starting prompt reaches Pi as one argument. */
const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * An open Otty window to add a tab to. Undefined when Otty is not running: then the caller uses tmux,
 * so a background service never starts a second Otty app.
 */
export async function ottyWindow(cli: string, run: (cmd: string, args: string[]) => Promise<string> = defaultRun): Promise<string | undefined> {
  try {
    const list = JSON.parse(await run(cli, ["window", "list", "--json", "--timeout", "1500"]))?.data;
    if (!Array.isArray(list) || !list.length) return undefined;
    return String((list.find((w: any) => w.focused) ?? list[0]).id);
  } catch { return undefined; }
}
/** Bring an existing Otty tab whose title contains `name` to the front. True if one was found. */
export async function focusOttyTab(name: string, cli = ottyCli(), run: (cmd: string, args: string[]) => Promise<string> = defaultRun): Promise<boolean> {
  try {
    const tabs = JSON.parse(await run(cli, ["tab", "list", "--json", "--timeout", "1500"]))?.data;
    const tab = Array.isArray(tabs) && tabs.find((t: any) => String(t.title ?? "").includes(name));
    if (!tab) return false;
    await run(cli, ["tab", "focus", String(tab.id)]);
    return true;
  } catch { return false; }
}
const defaultRun = (cmd: string, args: string[]) => new Promise<string>((ok, bad) => execFile(cmd, args, { timeout: 10_000 }, quietly((e, out) => (e ? bad(e) : ok(String(out))))));
export type Run = (cmd: string, args: string[]) => Promise<string>;

/**
 * Open an Otty tab in the background (brook 11-13: "my Mac sometimes switches to another session, as if a new session
 * opened"). Otty 1.6.5 makes a new tab the active one even with --no-focus and has no flag that avoids it, so: note the
 * active tabs, open, then focus the one that lost its place. `tab focus` also brings Otty forward, so when brook was in
 * another app, that app comes back to the front. The one place Phi opens a background tab (hub launch, 4u wake, reopen
 * after a restart). `args` = what follows `otty tab new`.
 */
export async function ottyBackgroundTab(args: string[], cli = ottyCli(), run: Run = defaultRun): Promise<void> {
  const active = async () => { try { return (JSON.parse(await run(cli, ["tab", "list", "--json", "--timeout", "1500"]))?.data ?? []).filter((t: any) => t?.active).map((t: any) => String(t.id)); } catch { return [] as string[]; } };
  const front = async () => { try { return /="([^"]+)"/.exec(await run("lsappinfo", ["info", "-only", "bundleid", (await run("lsappinfo", ["front"])).trim()]))?.[1]; } catch { return undefined; } };
  const [was, app] = [await active(), await front()];
  await run(cli, ["tab", "new", ...args.filter(a => a !== "--no-focus"), "--no-focus"]);
  const now = new Set(await active());
  let moved = false;
  for (const id of was) if (!now.has(id)) { try { await run(cli, ["tab", "focus", id]); moved = true; } catch { /* that tab closed meanwhile */ } }
  if (moved && app && (await front()) !== app) { try { await run("open", ["-b", app]); } catch { /* the app quit */ } }
}

export async function launchPi(dir: string, mode: RemoteMode, options: { spawn?: Spawner; hasOtty?: boolean; session?: string; prompt?: string; sessionId?: string; name?: string; model?: string; focus?: boolean; skill?: string; run?: Run; window?: (cli: string) => Promise<string | undefined> } & TmuxPlace = {}): Promise<Launch> {
  // Tests force the choice with hasOtty. Otherwise: Otty only if a window is already open (adds a tab), else tmux.
  const cli = options.hasOtty === false ? false : options.hasOtty === true ? "otty" : onPath("otty") ? "otty" : existsSync(ottyAppCli) ? ottyAppCli : false;
  const win = cli && (options.hasOtty === undefined || options.window) ? await (options.window ?? ottyWindow)(cli) : undefined;
  const useOtty = cli && (win !== undefined || options.hasOtty === true && !options.window) ? cli : false;
  const launch = launchCommand(dir, mode, useOtty, { session: options.session, prompt: options.prompt, sessionId: options.sessionId, name: options.name, model: options.model, focus: options.focus, skill: options.skill }, win, options);
  // A background Otty tab goes through the one helper that gives brook's tab back (tests that pass their own spawn see the plain command).
  if (useOtty && !options.focus && (options.run || !options.spawn)) await ottyBackgroundTab(launch.args.slice(2), useOtty, options.run);
  else await (options.spawn ?? detachedSpawn)(launch.command, launch.args);
  return launch;
}
