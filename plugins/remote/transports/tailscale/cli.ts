// The tailscale CLI, one way: the socket is config `remote.tailscale.socket`, else $TAILSCALE_SOCKET, else the userspace
// tailscaled socket (~/.local/share/tailscaled/sock) when it exists, else the CLI default.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
export type Command = (name: string, args: string[]) => Promise<string>;
const run: Command = async (name, args) => (await exec(name, args, { timeout: 4_000, maxBuffer: 1024 * 1024 })).stdout;

export function tailscaleSocket(settings: { socket?: unknown } = {}): string {
  if (typeof settings.socket === "string" && settings.socket) return settings.socket;
  const sock = join(homedir(), ".local/share/tailscaled/sock");
  return process.env.TAILSCALE_SOCKET || (existsSync(sock) ? sock : "");
}
/** `tailscale <args>` with the right socket. */
const tailscaleCmd = (socket: string, command: Command = run) => (args: string[]) => command("tailscale", socket ? [`--socket=${socket}`, ...args] : args);
export const tailscaleJson = async (socket: string, args: string[], command?: Command) => JSON.parse(await tailscaleCmd(socket, command)(args));

/** Only trust a private Serve route that points at our loopback hub, never Funnel. */
export function privateServeUrl(config: any, dnsName: string, port: number): string | undefined {
  if (!dnsName || !config?.Web || typeof config.Web !== "object") return;
  const hostname = dnsName.replace(/\.$/, "").toLowerCase();
  for (const [hostPort, web] of Object.entries(config.Web) as [string, any][]) {
    const [host, httpsPort] = hostPort.toLowerCase().split(":");
    if (host !== hostname || httpsPort !== "443" || config.AllowFunnel?.[hostPort]) continue;
    const proxy = web?.Handlers?.["/"]?.Proxy;
    if (proxy === `http://127.0.0.1:${port}` || proxy === `http://localhost:${port}`) return `https://${hostname}/`;
  }
}

const json = async (ts: (a: string[]) => Promise<string>, args: string[], fail: string) => { try { return JSON.parse(await ts(args)); } catch { throw Error(fail); } };
const isEmpty = (c: any) => ![c?.Web, c?.TCP, c?.AllowFunnel].some(x => x && Object.keys(x).length);
const NOT_CONNECTED = "Connect Tailscale on your Mac and iPhone, then run /rc again.";

/** Start an empty private Serve for the hub. A one-time approval link is opened and thrown as what to do. */
async function startServe(ts: (a: string[]) => Promise<string>, port: number, command: Command): Promise<any> {
  try {
    await ts(["serve", "--bg", String(port)]);
    return JSON.parse(await ts(["serve", "status", "--json"]));
  } catch (error: any) {
    const approval = `${error?.stdout || ""}\n${error?.stderr || ""}`.match(/https:\/\/login\.tailscale\.com\/f\/serve\?node=[A-Za-z0-9_-]+/);
    if (!approval) return undefined;
    try { await command(process.platform === "darwin" ? "open" : "xdg-open", [approval[0]]); } catch {}
    throw Error(`Tailscale Serve needs one-time approval: ${approval[0]}. Approve it, then run /rc again.`);
  }
}

/** The tailnet https URL that serves the hub. `setup` starts an empty Serve (never replaces another route). Throws what to fix. */
export async function serveUrl(port: number, socket: string, { setup = false, command = run }: { setup?: boolean; command?: Command } = {}): Promise<string> {
  const ts = tailscaleCmd(socket, command);
  const state = await json(ts, ["status", "--json"], NOT_CONNECTED);
  if (state.BackendState !== "Running" || !state.Self?.DNSName) throw Error(NOT_CONNECTED);
  const config = await json(ts, ["serve", "status", "--json"], "Could not inspect Tailscale Serve. Run tailscale serve status on your Mac.");
  let url = privateServeUrl(config, state.Self.DNSName, port);
  if (!url && setup && isEmpty(config)) url = privateServeUrl(await startServe(ts, port, command), state.Self.DNSName, port);
  if (!url) throw Error("Tailscale Serve is not privately routing to Phi Remote. Check tailscale serve status; do not use Funnel.");
  return url;
}
