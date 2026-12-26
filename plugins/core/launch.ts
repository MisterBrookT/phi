// Start Pi in tmux on Phi's own server, viewed in an Otty tab when Otty is open, or focus an existing tab. Shared by remote and foryou.
import { quietly } from "./stale.ts";
import { execFile, spawn as nodeSpawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { readFile } from "node:fs/promises";
import { basename, delimiter, join } from "node:path";
import { remoteDefaultPort, remoteHost, remoteTokenPath } from "./hub-paths.ts";
import { PHI_TMUX, tmuxServer } from "./tmux-server.ts";

/** PHI_REMOTE_AUTOSTART for the new Pi: "1" = remote on (which transports carry it is the hub's config). */
export type RemoteMode = "1";
export interface Launch { command: string; args: string[] }

/** Otty's CLI: on PATH inside Otty shells; background services (launchd, the pill) use the app bundle. */
export const ottyAppCli = "/Applications/Otty.app/Contents/MacOS/otty-cli";

/** Extra Pi arguments for a launch: a fixed session to create or resume, its name, and a first prompt. */
export interface PiArgs { session?: string; prompt?: string; sessionId?: string; name?: string; model?: string; focus?: boolean; skill?: string }

/** The one tmux server Phi starts Pis on (brook 12-18: quitting Otty killed every pi, since each was a child of an Otty
 *  shell). tmux owns the pi; an Otty tab or the Mac app's terminal only attaches, so quitting a terminal kills a client.
 *  brook 12-18 (#72 failed): the server itself must not belong to a terminal either. macOS tears down every process an app is
 *  responsible for when it quits, and a tmux server started by `new-session -A` in an Otty shell was Otty's. So only the hub
 *  (a svkit/launchd job) starts the server: it keeps it up (`ensureTmuxServer`), it creates sessions (`new-session -d`), and
 *  any other process creates with `tmux -N` (never start a server) after asking the hub to ensure it (POST /api/tmux). */
export { PHI_TMUX };
/** The 12-18 server on "phi" (Otty's): still listed so its pis can be found and attached until they moved. */
export const OLD_PHI_TMUX = "phi";
/** Where a launch runs: tmux socket (tests use their own), session name, per-session env (tmux's server env goes stale). */
export interface TmuxPlace { socket?: string; tmuxName?: string; env?: Record<string, string> }

/** True in the hub process: it may start the tmux server. Set once by the hub's entry point (and the flow test's fake hub). */
let hubProcess = false;
export const markHubProcess = () => { hubProcess = true; };
/** The command that keeps a socket's server up even with no sessions; run only by the hub. */
// Extended keys (brook 12-19, Pi docs/tmux.md): without them tmux sends Shift/Alt/Ctrl+Enter as plain Enter and Pi warns. Server
// options, so setting them on a running server applies too (the hub runs this at start and every minute).
export const ensureServerArgs = (socket = PHI_TMUX) => [...tmuxServer(socket), "-f", "/dev/null", "start-server", ";", "set-option", "-g", "exit-empty", "off",
  ";", "set-option", "-s", "extended-keys", "on", ";", "set-option", "-s", "extended-keys-format", "csi-u",
  ";", "set-option", "-s", "terminal-features[9]", "xterm*:extkeys", // a fixed index: re-running never grows the list
  ";", "set-option", "-g", "mouse", "off"]; // on by default since tmux 3.8: tmux then takes the drag, and selected text is not copied
/** Start the server on `socket` if it is not running (idempotent). Hub only: the server's responsible process is then the hub's.
 *  cwd $HOME: a server keeps its start cwd for life, and one started in a release folder kept that release from pruning (12-19). */
export const ensureTmuxServer = (socket = PHI_TMUX) => new Promise<void>((ok, bad) =>
  execFile("tmux", ensureServerArgs(socket), { cwd: homedir(), env: { ...process.env, SHELL: "/bin/sh" }, timeout: 10_000 }, quietly(e => (e ? bad(e) : ok()))));
/** Outside the hub: ask the hub to ensure the server (POST /api/tmux on loopback with the hub token). */
async function askHubForServer(socket: string): Promise<void> {
  const token = (await readFile(remoteTokenPath, "utf8")).trim();
  const r = await fetch(`http://${remoteHost}:${Number(process.env.PHI_REMOTE_PORT || remoteDefaultPort)}/api/tmux`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ socket }), signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`the hub could not start the ${socket} tmux server (${r.status})`);
}

/** The command that starts Pi in `dir` with remote control already on, as a detached tmux session on the phi socket.
 *  With `otty`, the command opens an Otty tab that only attaches to that session (`attach -t`), never creates one: the
 *  session is created first by `createCommand`. */
export function launchCommand(dir: string, mode: RemoteMode, otty: boolean | string, pi_: string | PiArgs = {}, window?: string, place: TmuxPlace = {}): Launch {
  const a: PiArgs = typeof pi_ === "string" ? { prompt: pi_ } : pi_;
  const create = createCommand(dir, mode, a, place);
  if (!otty) return create;
  const attach = ["tmux", ...tmuxServer(place.socket), "attach", "-t", `=${create.args[create.args.indexOf("-s") + 1]}`];
  // Always a tab in an existing Otty window; never a second Otty process. The tab is only a view of the tmux session.
  return { command: typeof otty === "string" ? otty : "otty", args: ["tab", "new", ...(window ? ["--window", window] : []), "--cwd", dir, "--command", attach.map(shellWord).join(" "), ...(a.focus ? [] : ["--no-focus"])] };
}
/** `tmux new-session -d` for the pi: -f /dev/null = no user tmux config; the server runs with SHELL=/bin/sh so PATH reaches pi
 *  unchanged (a login fish resets it). */
function createCommand(dir: string, mode: RemoteMode, a: PiArgs, place: TmuxPlace): Launch {
  const env = Object.entries(place.env ?? {}).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
  return { command: "tmux", args: [...tmuxServer(place.socket), "-f", "/dev/null", "new-session", "-d", "-s", place.tmuxName ?? tmuxName(a), "-c", dir, ...env, piCommand(mode, a)] };
}
/** V8 flags every Pi the hub starts runs with (phi-perf 12-20). Node's default heap sizing let an idle Pi on a long session
 *  grow to ~780 MB footprint for a ~135 MB live heap (14 Pis = 9 GB swap); an explicit old-space limit makes V8 size the heap
 *  to what is live: the same 26 MB session opens at ~340 MB, same CPU. 1792 MB is over 2x the largest Pi peak seen (811 MB).
 *  Flags on the node command line, not NODE_OPTIONS, so a `node` the Pi runs (tests, builds) keeps Node's defaults. */
export const PI_NODE_FLAGS = ["--max-semi-space-size=1", "--max-old-space-size=1792"];
/** `env PHI_REMOTE_AUTOSTART=1 node <PI_NODE_FLAGS> "$(command -v pi)" ...` with the launch's arguments. */
const piCommand = (mode: RemoteMode, a: PiArgs) => `env PHI_REMOTE_AUTOSTART=${mode} node ${PI_NODE_FLAGS.join(" ")} "$(command -v pi)"${a.session ? ` --session ${shellQuote(a.session)}` : ""}${a.sessionId ? ` --session-id ${shellQuote(a.sessionId)}` : ""}${a.name ? ` --name ${shellQuote(a.name)}` : ""}${a.model ? ` --model ${shellQuote(a.model)}` : ""}${a.skill ? ` --skill ${shellQuote(a.skill)}` : ""}${a.prompt ? ` ${shellQuote(a.prompt)}` : ""}`;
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
  // Not unref'd: the caller awaits the exit code (tmux new-session -d and otty tab new return at once), and a short-lived
  // caller would otherwise exit before hearing it.
  child.once("exit", quietly(code => code === 0 ? resolve() : reject(Error(`${command} exited with ${code}`))));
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

/** A background Otty tab that shows the tmux session `name`; fails when Otty has no window. */
export async function openTab(dir: string, name: string, socket?: string): Promise<void> {
  const cli = ottyCli(), window = await ottyWindow(cli);
  if (!window) throw new Error("Otty has no window");
  await ottyBackgroundTab(["--window", window, "--cwd", dir, "--command", ["tmux", ...tmuxServer(socket), "attach", "-t", `=${name}`].map(shellWord).join(" ")], cli);
}

export async function launchPi(dir: string, mode: RemoteMode, options: { spawn?: Spawner; hasOtty?: boolean; session?: string; prompt?: string; sessionId?: string; name?: string; model?: string; focus?: boolean; skill?: string; run?: Run; window?: (cli: string) => Promise<string | undefined> } & TmuxPlace = {}): Promise<Launch> {
  // Tests force the choice with hasOtty. Otherwise: Otty only if a window is already open (adds a tab), else tmux only.
  const cli = options.hasOtty === false ? false : options.hasOtty === true ? "otty" : onPath("otty") ? "otty" : existsSync(ottyAppCli) ? ottyAppCli : false;
  const win = cli && (options.hasOtty === undefined || options.window) ? await (options.window ?? ottyWindow)(cli) : undefined;
  const useOtty = cli && (win !== undefined || options.hasOtty === true && !options.window) ? cli : false;
  const a: PiArgs = { session: options.session, prompt: options.prompt, sessionId: options.sessionId, name: options.name, model: options.model, focus: options.focus, skill: options.skill };
  const create = createCommand(dir, mode, a, options), socket = options.socket ?? PHI_TMUX;
  // The session first, detached. A caller's own spawn (tests, a hub plugin) runs it as is; otherwise the hub ensures the
  // server and creates, and any other process asks the hub for the server and creates with -N (never starts one itself).
  if (options.spawn) await options.spawn(create.command, create.args);
  else if (hubProcess) { await ensureTmuxServer(socket); await detachedSpawn(create.command, create.args); }
  else { await askHubForServer(socket); await detachedSpawn(create.command, ["-N", ...create.args]); }
  if (!useOtty) return create;
  const tab = launchCommand(dir, mode, useOtty, a, win, options);
  // A background Otty tab goes through the one helper that gives brook's tab back (tests that pass their own spawn see the plain command).
  if (!options.focus && (options.run || !options.spawn)) await ottyBackgroundTab(tab.args.slice(2), useOtty, options.run);
  else await (options.spawn ?? detachedSpawn)(tab.command, tab.args);
  return tab;
}
