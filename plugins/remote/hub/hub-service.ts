// The phone hub as its own always-on service (brook 11-10: "can we use a wifi here? so that every session just connects to it?").
// process-compose runs `node plugins/remote/hub/hub-service.ts` (mackit/phi-hub.yaml). Sessions only connect over
// loopback HTTP (PUT /agent/:id, GET /agent/:id/next); a hub restart is a 404 they answer with a fresh PUT.
// Everything the session-hosted hub did lives here: hub plugins, New session, push, the transports, cover, reopen.
// The token, relay key and push keys are read from their files, never argv or env (they would show in `ps`).
import { quiet, quietAsync, quietly, quietlyVoid } from "../../core/stale.ts";
import { KEEP_DAYS, prune } from "../../../state/agents.ts";
import { appendFileSync, existsSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { phiHome } from "../../core/phi-home.ts";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { HubJob, HubPlugin, HubPluginInstance, RelayRule } from "../../core/hub-plugin.ts";
import { hiddenPackages, pluginFiles } from "../../core/installed.ts";
import { recordRegistered, runDir } from "../../core/launch-guard.ts";
import { ensureTmuxServer, launchPi, markHubProcess, PHI_TMUX, type Spawner } from "../../core/launch.ts";
import { defaultReopenDeps, liveIds, reopenAfterBoot } from "../mac/reopen.ts";
import { hubCodeVersion } from "./hub-handoff.ts";
import { codeVersion } from "../session/remote-autoreload.ts";
import { spawnSync } from "node:child_process";
import { bypassProxyForLoopback } from "../session/remote-loopback.ts";
import { createPushSender } from "../push/remote-push.ts";
import { startRemoteHub, type RemoteHub } from "./remote-hub.ts";
import { readRemoteToken } from "../../core/hub-paths.ts";
import { remoteDefaultPort, remoteHost, remoteTokenPath } from "../../core/hub-paths.ts";
import { configLookWarnings, configUnknown, readConfig } from "../../core/config.ts";
import { enabledTransports, startTransports } from "../transports/index.ts";
import type { Transport } from "../transports/types.ts";
import { startPrivacyCover } from "../mac/privacy-cover.ts";
import { continueStopped, startNetEnv, startProxyWatch } from "./net-env.ts";
import { startReleaseAlerts } from "./release-alerts.ts";
import type { HubContext } from "../../core/hub-plugin.ts";

const phiRoot = dirname(dirname(dirname(dirname(fileURLToPath(import.meta.url)))));

/** launchd and process-compose start the service with a thin PATH and no terminal env. A phone "New session" needs tmux, pi and node. */
export function serviceEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv & { PATH: string } {
	const home = env.HOME || homedir();
	const want = [join(home, ".pi/agent/bin"), join(home, ".phi/bin"), join(home, ".local/bin"), "/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];
	const have = (env.PATH ?? "").split(delimiter).filter(Boolean);
	const out: NodeJS.ProcessEnv = { ...env, PATH: [...have, ...want.filter(p => !have.includes(p))].join(delimiter), LANG: env.LANG || "en_US.UTF-8" };
	bypassProxyForLoopback(out);
	return out as NodeJS.ProcessEnv & { PATH: string };
}

export interface HubPluginSpec { name: string; load: () => Promise<{ hub: HubPlugin; job?: HubJob } | undefined> }
/** The public hub API (core/hub-plugin.ts): a plugin that adds phone routes ships `plugins/<name>/hub.ts` exporting
 * `hub` (a HubPlugin, named by its folder) and `relay` (its RelayRule), in the base or any installed package
 * (core/installed.ts). The service finds those files; it names no feature itself. */
export const hubEntries = (): string[] => pluginFiles("hub.ts");
type HubEntry = { hub?: HubPlugin; relay?: RelayRule; job?: HubJob };
const fromEntry = (file: string): HubPluginSpec & { relay: () => Promise<RelayRule | undefined> } => {
	const mod = () => import(pathToFileURL(file).href) as Promise<HubEntry>;
	return { name: basename(dirname(file)), load: async () => { const m = await mod(); return m.hub ? { hub: m.hub, job: m.job } : undefined; }, relay: async () => (await mod()).relay };
};
const remoteOwn = [
	{ name: "mac-controls", load: async () => ({ hub: (await import("../mac/mac-controls.ts")).macControlsHub() }), relay: async () => (await import("../mac/mac-controls.ts")).macControlsRelayAllowed },
	{ name: "open-quickly", load: async () => ({ hub: (await import("./open-quickly.ts")).openQuicklyHub() }), relay: async () => (await import("./open-quickly.ts")).openQuicklyRelayAllowed },
	{ name: "inspector", load: async () => ({ hub: (await import("./inspector-routes.ts")).inspectorHub() }), relay: async () => (await import("./inspector-routes.ts")).inspectorRelayAllowed },
	{ name: "settings", load: async () => ({ hub: (await import("./settings-routes.ts")).settingsHub() }), relay: async () => (await import("./settings-routes.ts")).settingsRelayAllowed },
	{ name: "model-roles", load: async () => ({ hub: (await import("./model-roles.ts")).modelRolesHub() }), relay: async () => (await import("./model-roles.ts")).modelRolesRelayAllowed },
	{ name: "gateway", load: async () => ({ hub: (await import("./gateway.ts")).gatewayHub() }), relay: async () => (await import("./gateway.ts")).gatewayRelayAllowed },
	{ name: "groups", load: async () => ({ hub: (await import("./groups.ts")).groupsHub() }), relay: async () => (await import("./groups.ts")).groupsRelayAllowed },
	{ name: "code", load: async () => ({ hub: (await import("./code-server.ts")).codeServerHub() }), relay: async () => (await import("./code-server.ts")).codeRelayAllowed },
];
/** Asked before the found hub.ts files: it answers for the accounts phi manages itself, and leaves the others' sign-ins to pi-x's routes. */
const accountsFirst = { name: "accounts", load: async () => (await import("./accounts.ts")).accounts(), relay: async () => (await import("./accounts.ts")).accountsRelayAllowed };
const allSpecs = () => [accountsFirst, ...hubEntries().map(fromEntry), ...remoteOwn];
/** Every hub plugin the service loads: accounts, the found hub.ts files, then remote's own. */
export const defaultHubPlugins: HubPluginSpec[] = allSpecs();
// The relay forwards a plugin's routes only once registered (core/hub-plugin.ts); the service registers the same rules.
const relayRules = async () => {
	const { registerHubPlugin } = await import("../../core/hub-plugin.ts");
	for (const spec of allSpecs()) try { const r = await spec.relay(); if (r) registerHubPlugin(`relay:${spec.name}`, () => ({}), r); } catch {}
};

/** One plugin's crash (start or any hook) is logged and skipped; the hub keeps serving. */
function guarded(name: string, plugin: HubPlugin, log: (s: string) => void): HubPlugin {
	return ctx => {
		let inst: HubPluginInstance;
		try { inst = plugin(ctx); } catch (e) { log(`hub plugin ${name} failed to start: ${(e as Error)?.message ?? e}`); return {}; }
		const wrap = <K extends keyof HubPluginInstance>(k: K, fallback: unknown) => {
			const fn = inst[k] as any;
			if (typeof fn !== "function") return undefined;
			return ((...a: any[]) => { try { const r = fn.apply(inst, a); return r && typeof r.then === "function" ? r.catch((e: any) => { log(`hub plugin ${name} ${k}: ${e?.message ?? e}`); return fallback; }) : r; } catch (e) { log(`hub plugin ${name} ${k}: ${(e as Error)?.message ?? e}`); return fallback; } }) as any;
		};
		return { route: wrap("route", undefined), initial: wrap("initial", []), summary: wrap("summary", undefined), session: wrap("session", undefined), sessionJoined: wrap("sessionJoined", undefined), sessionClosed: wrap("sessionClosed", undefined), close: wrap("close", undefined) };
	};
}

/** Once a day (first 10 min after start): session event files older than KEEP_DAYS go (state/agents.ts prune). */
export function startEventCap(log: (s: string) => void, o: { firstMs?: number } = {}): () => void {
	const run = () => { try { const gone = prune(); if (gone.length) log(`session events: ${gone.length} file${gone.length === 1 ? "" : "s"} older than ${KEEP_DAYS} days removed`); } catch { /* next day */ } };
	const first = setTimeout(quietly(run), o.firstMs ?? 10 * 60_000), timer = setInterval(quietly(run), 24 * 3_600_000);
	first.unref?.(); timer.unref?.();
	return () => { clearTimeout(first); clearInterval(timer); };
}

export interface HubServiceOptions {
	port?: number; tokenPath?: string;
	/** The transports to run (default: config `remote.transports`); [] = none. */
	transports?: Transport[];
	plugins?: HubPluginSpec[];
	/** Test seams; all on by default. */
	reopen?: boolean; cover?: boolean; watchCode?: boolean; jobs?: boolean; eventCap?: boolean;
	spawn?: Spawner;
	/** Hub handoff: runs after every module and plugin loaded, right before the port is taken (the old worker frees it). */
	beforeListen?: () => Promise<void>;
	/** The MCP listener's port (default PHI_MCP_PORT or 8790); false = off. It runs only while ~/.pi/agent/phi-remote/mcp-token exists. */
	mcpPort?: number | false;
	/** Keep Phi's tmux server up from this process (brook 12-18: a server a terminal app started died with the app). Only the
	 *  real hub passes it (PHI_TMUX); tests pass their own socket or leave it off. */
	tmuxSocket?: string;
	/** Test seam: wait this long before loading plugins (a slow worker start, as under heavy load or swap). */
	loadDelayMs?: number;
	/** mls net (net-env.ts): the script (default ~/.mlschedule or ~/.mlkit net.sh; false = keep the inherited env), how often
	 *  to reread it, and the proxy watch period (false = off). */
	net?: { script?: string | false; everyMs?: number; watchMs?: number | false; sessionsDir?: string };
	log?: (line: string) => void;
}

export async function startHubService(o: HubServiceOptions = {}) {
	Object.assign(process.env, serviceEnv());
	// Node read it at start and keeps caching this process. The tmux server passed it on to every session and test run: 8 GB in 9 days (12-30).
	delete process.env.NODE_COMPILE_CACHE;
	const tokenPath = o.tokenPath ?? remoteTokenPath, dir = dirname(tokenPath);
	const logFile = join(dir, "relay.log");
	const log = o.log ?? ((line: string) => { try { if (existsSync(logFile) && statSync(logFile).size > 200_000) renameSync(logFile, logFile + ".1"); appendFileSync(logFile, `${new Date().toISOString()} pid=${process.pid} hub-service ${line}\n`); } catch {} });
	const port = o.port ?? remoteDefaultPort;
	const token = await readRemoteToken(tokenPath);
	const transports = o.transports ?? enabledTransports();
	if (o.loadDelayMs) await new Promise(r => setTimeout(r, o.loadDelayMs));
	const loaded: string[] = [], plugins: HubPlugin[] = [], jobs: HubJob[] = [];
	for (const spec of o.plugins ?? defaultHubPlugins) {
		try { const m = await spec.load(); if (!m?.hub) throw new Error("no hub export"); plugins.push(guarded(spec.name, m.hub, log)); if (m.job) jobs.push(m.job); loaded.push(spec.name); }
		catch (e) { log(`hub plugin ${spec.name} failed to load: ${(e as Error)?.message ?? e}`); }
	}
	if (!o.plugins) await relayRules();
	// Proxy env from mls net, before any session starts; the push for a dead proxy goes through the hub's notify.
	const net = await startNetEnv({ script: o.net?.script, everyMs: o.net?.everyMs, log });
	let hubCtx: HubContext | undefined;
	plugins.push(ctx => { hubCtx = ctx; return {}; });
	// The hub owns Phi's tmux server: started here, kept (exit-empty off), re-made by a cheap check if it is gone.
	if (o.tmuxSocket) { markHubProcess(); await ensureTmuxServer(o.tmuxSocket).catch(e => log(`tmux server did not start: ${(e as Error)?.message ?? e}`)); }
	const launch = async (cwd: string, session?: string, first?: { prompt?: string; model?: string; sessionId?: string; name?: string; skill?: string; tmuxName?: string; env?: Record<string, string> }) => {
		await launchPi(cwd, { spawn: o.spawn, session, ...first, env: { ...net.sessionEnv(), ...first?.env }, running: async id => (await liveIds(runDir(), o.tmuxSocket)).has(id), ...(o.tmuxSocket ? { socket: o.tmuxSocket } : {}) });
	};
	const ensureTmux = async (socket: string) => { markHubProcess(); await ensureTmuxServer(socket); };
	// A handoff: the old worker is still closing its port; retry for up to 3 s.
	const listen = async () => { for (let i = 0; ; i++) { try { return await startRemoteHub({ token, port, phiHome: phiHome(), launch, ensureTmux, plugins, transports, onRegistered: (open, quit) => recordRegistered(open, undefined, undefined, undefined, quit), push: createPushSender(join(dir, "push.json")) }); } catch (e) { if ((e as any)?.code !== "EADDRINUSE" || i >= 60) throw e; await new Promise(r => setTimeout(r, 50)); } } };
	await o.beforeListen?.();
	const hub: RemoteHub = await listen();
	log(`hub up on ${remoteHost}:${hub.port} plugins=${loaded.join(",")}`);
	const stops: (() => void)[] = [() => net.stop()];
	if (o.net?.watchMs !== false) { const w = startProxyWatch({ proxy: () => process.env.HTTPS_PROXY || process.env.https_proxy, notify: m => hubCtx?.notify(m), onFail: () => void quiet(() => net.refresh()), onBack: () => void quiet(() => hubCtx && continueStopped(hubCtx, o.net?.sessionsDir, log)), everyMs: o.net?.watchMs, log }); stops.push(w.stop); }
	const links = await startTransports(transports, { port: hub.port, token, log });
	// The read-only MCP listener (mcp.ts): on only while its token file exists; its own port, /mcp only.
	const mcpTokenFile = join(dir, "mcp-token");
	const mcp = o.mcpPort !== false && existsSync(mcpTokenFile) ? await (async () => { const m = await import("./mcp.ts"); return m.startMcpServer({ get: m.hubGetter(`http://${remoteHost}:${hub.port}`, token), port: (o.mcpPort as number | undefined) ?? (Number(process.env.PHI_MCP_PORT) || m.mcpDefaultPort), tokenPath: mcpTokenFile, log }); })().catch(e => { log(`mcp did not start: ${(e as Error)?.message ?? e}`); return undefined; }) : undefined;
	if (mcp) log(`mcp on ${remoteHost}:${mcp.port}`);
	for (const line of hiddenPackages()) log(line);
	for (const w of configLookWarnings()) log(`${w}; its default is used`);
	const unknown = configUnknown(); if (unknown.length) log(`config.json keys no installed plugin knows: ${unknown.join(", ")}`);
	log(`transports: ${transports.map(t => t.name).join(", ") || "none"}`);
	if (o.jobs !== false) for (const job of jobs) try { stops.push(job(log)); } catch (e) { log(`hub job failed to start: ${(e as Error)?.message ?? e}`); }
	if (o.jobs !== false) stops.push(startReleaseAlerts({ config: () => readConfig().release.alerts, ctx: () => hubCtx }).stop);
	if (o.tmuxSocket) { const sock = o.tmuxSocket, t = setInterval(quietly(() => void ensureTmuxServer(sock).catch(() => {})), 60_000); t.unref?.(); stops.push(() => clearInterval(t)); }
	if (o.eventCap !== false) stops.push(startEventCap(log));
	if (o.cover !== false) stops.push(startPrivacyCover(log));
	if (o.reopen !== false) { const t = setTimeout(quietly(() => void reopenAfterBoot(defaultReopenDeps({ socket: o.tmuxSocket, env: net.sessionEnv })).catch(e => log(`reopen: ${(e as Error)?.message ?? e}`))), 20_000); t.unref?.(); stops.push(() => clearTimeout(t)); }
	// Run without the supervisor (hub-handoff.ts): new hub code on disk exits, and process-compose (restart: always) starts the new code.
	if (o.watchCode !== false) {
		const hash = () => hubCodeVersion(phiRoot);
		const start = hash();
		// brook 11-17 ("my iphone now says reconnecting"): every restart drops the phone link for 5-60 s, and with several
		// workers committing the hub restarted 68 times in a day. Restart only once the code has been quiet for 90 s.
		let seen = start, changedAt = 0;
		const t = setInterval(quietly(() => { const h = hash(); if (h === start) return; if (h !== seen) { seen = h; changedAt = Date.now(); return; } if (Date.now() - changedAt < 90_000) return; log("phi code changed, restarting"); void quietAsync(() => close()).then(() => process.exit(0)); }), 10_000);
		t.unref?.(); stops.push(() => clearInterval(t));
	}
	let closing: Promise<void> | undefined;
	let releasing: Promise<void> | undefined;
	// Handoff: give up the port and every job, but keep the transport sockets answering (now through the new hub on the same port).
	const release = () => releasing ??= (async () => { links.retire(); for (const s of stops) try { s(); } catch {} await mcp?.close(); await hub.close(); })();
	const close = () => closing ??= (async () => { await release(); links.stop(); })();
	/** Resolves once every transport link is up (or after maxMs). */
	const linked = (maxMs = 15_000) => links.linked(maxMs);
	return { hub, loaded, port: hub.port, mcpPort: mcp?.port, close, release, linked };
}

/** V8 flags of the hub worker (phi-perf 12-20): with Node's default heap sizing the worker sat at ~575 MB footprint
 *  (peak 910 MB) for a much smaller live heap; an explicit old-space limit makes V8 size the heap to what is live, as for
 *  each Pi (launch.ts PI_NODE_FLAGS). */
export const HUB_NODE_FLAGS = ["--max-semi-space-size=1", "--max-old-space-size=1536"];

/** phi-hub's argv (apps/phi-hub/src/main.rs): the worker is `node <flags> {root}/plugins/remote/hub/hub-service.ts --worker`,
 *  `{root}` being the release ~/.phi/live points at when each worker starts. */
export function supervisorArgs(o: { root: string; code: string; dir: string; live?: string; execPath?: string; execArgv?: readonly string[] }): string[] {
	const live = o.live ?? (/\/releases\/[^/]+$/.test(o.root) ? join(dirname(dirname(o.root)), "live") : o.root);
	return ["--pidfile", join(o.dir, "hub-supervisor.pid"), "--log", join(o.dir, "relay.log"), "--live", live, "--code", o.code, "--",
		o.execPath ?? process.execPath, ...(o.execArgv ?? process.execArgv), ...HUB_NODE_FLAGS, "{root}/plugins/remote/hub/hub-service.ts", "--worker"];
}

/** Hub worker env: node's module compile cache (import 470 -> 320 ms measured 12-14) unless NODE_COMPILE_CACHE is set. */
export function hubWorkerEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
	return env.NODE_COMPILE_CACHE ? env : { ...env, NODE_COMPILE_CACHE: join(env.PHI_HOME || join(env.HOME || homedir(), ".phi"), "cache/node-compile") };
}

/** brook 11-25 ("the hub goes first"): while test runs and demos filled swap the hub missed checks and a phone message was
 * lost. Without root a process cannot lower its nice value (setpriority(-n) is EPERM), so the hub asks macOS for the most it
 * may: out of background QoS and throughput/latency tier 0 (`taskpolicy -B -t 0 -l 0`). Test runs go the other way
 * (scripts/test-run.mjs yieldToHub: nice 15 + `taskpolicy -b`). */
export function hubPriorityArgs(pid: number) { return ["-B", "-t", "0", "-l", "0", "-p", String(pid)]; }
function raiseHubPriority(log: (l: string) => void) {
	if (process.platform !== "darwin") return;
	const r = spawnSync("taskpolicy", hubPriorityArgs(process.pid), { stdio: "ignore" });
	if (r.status !== 0) log(`taskpolicy: could not raise priority (${r.error?.message ?? `exit ${r.status}`})`);
}

/** process-compose's health check: exit 0 when the hub answers /api/sessions with this Mac's token. */
async function check(port: number) {
	try { const token = await readRemoteToken(remoteTokenPath); const r = await fetch(`http://${remoteHost}:${port}/api/sessions`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) }); return r.ok; } catch { return false; }
}

// Started through the ~/.phi/live symlink, argv[1] is the link path and import.meta.url the real one: compare real paths.
if (process.argv[1] && fileURLToPath(import.meta.url) === (() => { try { return realpathSync(process.argv[1]); } catch { return process.argv[1]; } })()) {
	const port = Number(process.env.PHI_REMOTE_PORT || remoteDefaultPort);
	if (process.argv.includes("--check")) process.exit((await check(port)) ? 0 : 1);
	bypassProxyForLoopback();
	const logFile = join(dirname(remoteTokenPath), "relay.log");
	const log = (line: string) => { try { appendFileSync(logFile, `${new Date().toISOString()} pid=${process.pid} hub-service ${line}\n`); } catch {} };
	raiseHubPriority(log);
	if (process.argv.includes("--worker") && process.send) {
		// A hub worker (hub-handoff.ts protocol). It watches no code itself: the supervisor decides when to hand over.
		let svc: Awaited<ReturnType<typeof startHubService>> | undefined;
		const stop = () => void quietAsync(async () => { await svc?.close(); }).finally(() => process.exit(0));
		process.on("SIGTERM", stop); process.on("SIGINT", stop); process.on("disconnect", quietly(stop));
		const run = async (options: HubServiceOptions, beforeListen?: () => Promise<void>) => { svc = await startHubService({ port, tmuxSocket: PHI_TMUX, ...options, watchCode: false, beforeListen }); await svc.linked(); process.send!({ type: "up" }); };
		process.on("message", quietlyVoid(async (m: any) => {
			try {
				if (m?.type === "start" && !m.handoff) await run(m.options);
				// Load everything first; the old worker gives up the port only then, so the gap is just the listen.
				else if (m?.type === "start") await run(m.options, () => new Promise<void>(go => { process.on("message", quietly((n: any) => { if (n?.type === "listen") go(); })); process.send!({ type: "loaded" }); }));
				else if (m?.type === "release") { await svc?.release(); process.send!({ type: "released" }); }
				else if (m?.type === "stop") stop();
			} catch (e) { log(`worker: ${(e as Error)?.message ?? e}`); process.exit(1); }
		}));
	} else {
		// The process process-compose keeps is a small supervisor: new hub code is a handoff between workers, not a dropped link (brook 11-17).
		// phi-perf 12-20: the supervisor is apps/phi-hub (Rust, ~1 MB; as Node it held 104 MB for its whole life). This
		// process only finds or builds that binary for the live release and execs it, so no Node runtime stays resident.
		// It runs one worker per release (`{root}`: the release ~/.phi/live points at when that worker starts), hands over on
		// a flip, exits when the release's apps/phi-hub code differs from its own (process-compose starts it again), and stops the
		// supervisor recorded before it (brook 11-23: newest wins).
		const root = () => { const r = codeVersion(phiRoot); return r.startsWith("/") && existsSync(join(r, "plugins")) ? r : phiRoot; };
		const { crateBinary, crateDir, crateHash } = await import("./rust-bin.ts");
		const bin = await crateBinary("phi-hub", root());
		process.execve!(bin, [bin, ...supervisorArgs({ root: root(), code: crateHash(crateDir("phi-hub", root())), dir: dirname(remoteTokenPath) })], hubWorkerEnv(process.env));
	}
	process.on("uncaughtException", e => { try { appendFileSync(join(dirname(remoteTokenPath), "relay.log"), `${new Date().toISOString()} pid=${process.pid} hub-service uncaught: ${e?.stack ?? e}\n`); } catch {} });
}
