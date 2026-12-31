// Start Pi in tmux on Phi's own server. No terminal app takes part: the page shows the session, and a terminal may attach to it.
import { quietly } from "./stale.ts";
import { startOnce } from "./start-claim.ts";
import { execFile, spawn as nodeSpawn } from "node:child_process";
import { homedir } from "node:os";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readConfig } from "./config.ts";
import { remoteDefaultPort, remoteHost, remoteTokenPath } from "./hub-paths.ts";
import { PHI_TMUX, tmuxServer } from "./tmux-server.ts";

export interface Launch { command: string; args: string[] }

/** Extra Pi arguments for a launch: a fixed session to create or resume, its name, and a first prompt. */
export interface PiArgs { session?: string; prompt?: string; sessionId?: string; name?: string; model?: string; skill?: string }

/** The one tmux server Phi starts Pis on (brook 12-18: quitting Otty killed every pi, since each was a child of an Otty
 *  shell). tmux owns the pi; a terminal only attaches, so quitting one kills a client.
 *  brook 12-18 (#72 failed): the server itself must not belong to a terminal either. macOS tears down every process an app is
 *  responsible for when it quits, and a tmux server started by `new-session -A` in an Otty shell was Otty's. So only the hub
 *  (a process-compose or launchd job) starts the server: it keeps it up (`ensureTmuxServer`), it creates sessions (`new-session -d`), and
 *  any other process creates with `tmux -N` (never start a server) after asking the hub to ensure it (POST /api/tmux). */
export { PHI_TMUX };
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

/** The command that starts Pi in `dir`, remote on, as a detached tmux session on the phi socket. -f /dev/null = no user tmux
 *  config; the server runs with SHELL=/bin/sh so PATH reaches pi unchanged (a login fish resets it). */
export function launchCommand(dir: string, a: PiArgs = {}, place: TmuxPlace = {}): Launch {
  const env = Object.entries(place.env ?? {}).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
  const light = lightOn(a.name, place.tmuxName, a.sessionId, a.session && basename(a.session, ".jsonl").split("_").at(-1));
  return { command: "tmux", args: [...tmuxServer(place.socket), "-f", "/dev/null", "new-session", "-d", "-s", place.tmuxName ?? tmuxName(a), "-c", dir, ...env, piCommand(a, light)] };
}
/** V8 flags every Pi the hub starts runs with (phi-perf 12-20). Node's default heap sizing let an idle Pi on a long session
 *  grow to ~780 MB footprint for a ~135 MB live heap (14 Pis = 9 GB swap); an explicit old-space limit makes V8 size the heap
 *  to what is live: the same 26 MB session opens at ~340 MB, same CPU. 1792 MB is over 2x the largest Pi peak seen (811 MB).
 *  Flags on the node command line, not NODE_OPTIONS, so a `node` the Pi runs (tests, builds) keeps Node's defaults. */
export const PI_NODE_FLAGS = ["--max-semi-space-size=1", "--max-old-space-size=1792"];
/** The preload that keeps a long session's texts on disk. From a release it goes by the live link: releases are removed. */
const lightFlag = () => {
  const file = fileURLToPath(new URL("./light-history.ts", import.meta.url)).replace(/\/releases\/[^/]+\//, "/live/");
  return existsSync(file) ? [`--import=${pathToFileURL(file).href}`] : [];
};
export const isLightFlag = (flag: string) => /^--import=.*\/light-history\.ts$/.test(flag);
const lightOn = (...ids: (string | undefined)[]) => { try { const c = readConfig(); return c.lightHistory || c.lightHistoryOnly.some(n => ids.includes(n) || ids.includes(tmuxSafe(n))); } catch { return false; } };
/** The node flags for a Pi: PI_NODE_FLAGS, plus light history when config.json turns it on (or `light`: this Pi has it). */
export const piNodeFlags = (light = lightOn()) => [...PI_NODE_FLAGS, ...(light ? lightFlag() : [])];
/** `env PHI_REMOTE_AUTOSTART=1 node <piNodeFlags> "$(command -v pi)" ...` with the launch's arguments. */
const piCommand = (a: PiArgs, light: boolean) => `env PHI_REMOTE_AUTOSTART=1 node ${piNodeFlags(light).map(f => isLightFlag(f) ? shellQuote(f) : f).join(" ")} "$(command -v pi)"${a.session ? ` --session ${shellQuote(a.session)}` : ""}${a.sessionId ? ` --session-id ${shellQuote(a.sessionId)}` : ""}${a.name ? ` --name ${shellQuote(a.name)}` : ""}${a.model ? ` --model ${shellQuote(a.model)}` : ""}${a.skill ? ` --skill ${shellQuote(a.skill)}` : ""}${a.prompt ? ` ${shellQuote(a.prompt)}` : ""}`;
/** tmux forbids "." and ":" in names. */
const tmuxSafe = (s: string) => s.replace(/[.:]/g, "_");
/** A tmux session name: the pi's name, else its id, else a fresh one. */
const tmuxName = (a: PiArgs) => tmuxSafe(a.name || a.sessionId || (a.session ? basename(a.session).replace(/\.jsonl$/, "") : `pi-${Date.now().toString(36)}`));

export type Spawner = (command: string, args: string[]) => Promise<void>;
const detachedSpawn: Spawner = (command, args) => new Promise((resolve, reject) => {
  const child = nodeSpawn(command, args, { stdio: "ignore", detached: true, env: command === "tmux" ? { ...process.env, SHELL: "/bin/sh" } : process.env });
  child.once("error", reject);
  // Not unref'd: the caller awaits the exit code (tmux new-session -d returns at once), and a short-lived
  // caller would otherwise exit before hearing it.
  child.once("exit", quietly(code => code === 0 ? resolve() : reject(Error(`${command} exited with ${code}`))));
});

/** POSIX single-quote, so a starting prompt reaches Pi as one argument. */
const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

type LaunchOptions = PiArgs & TmuxPlace & { spawn?: Spawner; /** Does this session run now? Asked once more when its start is claimed. */ running?: (id: string) => Promise<boolean> };
/** Starts the Pi in tmux and returns the command it ran. */
export async function launchPi(dir: string, options: LaunchOptions = {}): Promise<Launch> {
  const create = launchCommand(dir, options, options), socket = options.socket ?? PHI_TMUX;
  // A caller's own spawn (tests, a hub plugin) runs the command as is; otherwise the hub ensures the server and creates, and
  // any other process asks the hub for the server and creates with -N (never starts one itself).
  const start = async () => {
    if (options.spawn) await options.spawn(create.command, create.args);
    else if (hubProcess) { await ensureTmuxServer(socket); await detachedSpawn(create.command, create.args); }
    else { await askHubForServer(socket); await detachedSpawn(create.command, ["-N", ...create.args]); }
  };
  await (options.session ? startOnce(options.session, start, options.running) : start());
  return create;
}
