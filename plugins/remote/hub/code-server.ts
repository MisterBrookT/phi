import { matchPageRoute } from "../api/session-routes.ts";
// VS Code in the browser (brook 11-17): code-server on the Mac, bound to 127.0.0.1 only, started on demand by the hub.
// The phone page asks POST /api/code {path?, line?}; the hub starts code-server if nothing listens on its port and answers
// {port, path} — the page frames http://127.0.0.1:<port><path> (directly on the Mac, via /pin/<port>/ when paired).
// With no target it opens where brook left off (the last folder, kept in ~/.phi/code.json).
import { quietly } from "../../core/stale.ts";
import { execFileSync, spawn as realSpawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { userPhi } from "../../core/phi-home.ts";
import type { HubPlugin } from "../../core/hub-plugin.ts";

const CODE_PORT = 3390;
let tailnetCache: string | undefined | null = null;
/** This Mac's tailnet name (<mac>.<tailnet>.ts.net), from the userspace tailscaled; cached. */
export function tailnetHost(): string | undefined {
	if (tailnetCache !== null) return tailnetCache;
	try {
		const out = execFileSync("/opt/homebrew/bin/tailscale", [`--socket=${join(homedir(), ".local/share/tailscaled/sock")}`, "status", "--json"], { encoding: "utf8", timeout: 5000 });
		tailnetCache = String(JSON.parse(out)?.Self?.DNSName || "").replace(/\.$/, "") || undefined;
	} catch { tailnetCache = undefined; }
	return tailnetCache;
}
export interface CodeTarget { path?: string; line?: number }

/** Folder of a target: the path if it is a folder, else its parent. */
const folderOf = (p: string, isDir: (p: string) => boolean) => (isDir(p) ? p : dirname(p));
const realIsDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** The code-server URL path for a target: ?folder=<dir>, plus a payload that opens a file at a line. */
export function codePath(target: CodeTarget | undefined, last: string, isDir = realIsDir): { path: string; folder: string } {
	const p = typeof target?.path === "string" && target.path.startsWith("/") ? target.path.replace(/\/+$/, "") || "/" : "";
	const folder = p ? folderOf(p, isDir) : last || homedir();
	const q = new URLSearchParams({ folder });
	if (p && !isDir(p)) {
		const line = Number.isInteger(target?.line) && target!.line! > 0 ? `:${target!.line}` : "";
		const payload: [string, string][] = [["openFile", `vscode-remote://${p}${line}`]];
		if (line) payload.push(["gotoLineMode", "true"]);
		q.set("payload", JSON.stringify(payload));
	}
	return { path: `/?${q}`, folder };
}

export const codeRelayAllowed = (path: string, method: string) => path === "/api/code" && method === "POST";

type Spawn = (cmd: string, args: string[], opts: any) => { on?(e: string, f: (...a: any[]) => void): void; unref?(): void; kill?(): void };
const listening = (port: number) => new Promise<boolean>(r => { const s = createConnection({ host: "127.0.0.1", port }); s.once("connect", quietly(() => { s.destroy(); r(true); })); s.once("error", quietly(() => r(false))); });
const statePath = () => process.env.PHI_CODE_STATE || join(userPhi(), "code.json");

export function codeServerHub(opts: { port?: number; spawn?: Spawn; bin?: string; state?: string; up?: (port: number) => Promise<boolean>; waitMs?: number; isDir?: (p: string) => boolean; tailnetHost?: () => string | undefined } = {}): HubPlugin {
	return () => {
		const port = opts.port ?? CODE_PORT, up = opts.up ?? listening, state = opts.state ?? statePath(), spawn = opts.spawn ?? (realSpawn as unknown as Spawn);
		let starting: Promise<void> | undefined;
		const readLast = () => { try { return String(JSON.parse(readFileSync(state, "utf8")).folder || ""); } catch { return ""; } };
		const bin = () => opts.bin ?? (["/opt/homebrew/bin/code-server", "/usr/local/bin/code-server"].find(existsSync) || "code-server");
		const ensure = () => starting ??= (async () => {
			if (await up(port)) return;
			// 127.0.0.1 only; no password because only this Mac (and the paired phone through the hub's encrypted pin proxy) reach it.
			const c = spawn(bin(), ["--bind-addr", `127.0.0.1:${port}`, "--auth", "none", "--disable-telemetry", "--disable-update-check"], { stdio: "ignore", detached: true });
			c.on?.("error", quietly(() => {})); c.unref?.();
			const until = Date.now() + (opts.waitMs ?? 15_000);
			while (Date.now() < until) { if (await up(port)) return; await new Promise(r => setTimeout(r, 200)); }
			throw new Error("code-server did not start");
		})().finally(() => { starting = undefined; });
		return {
			route(method, path, body) {
				if (!matchPageRoute("postCode", method, path)) return undefined;
				return (async () => {
					const b = await body().catch(() => ({}));
					const { path: p, folder } = codePath(b ?? {}, readLast(), opts.isDir);
					try { await ensure(); } catch (e: any) { return { status: 502, body: { error: e.message } }; }
					try { mkdirSync(dirname(state), { recursive: true }); writeFileSync(state, JSON.stringify({ folder })); } catch {}
					// brook 11-17 ("i need it in ipad"; chose Tailscale, port 3390, tailnet only): the iPad frames code-server through
					// `tailscale serve --https=3390`, the same way Kairos is on 3300. `remote` is that tailnet URL when known.
					const host = opts.tailnetHost ? opts.tailnetHost() : tailnetHost();
					return { status: 200, body: { port, path: p, ...(host ? { remote: `https://${host}:${port}${p}` } : {}) } };
				})();
			},
		};
	};
}
