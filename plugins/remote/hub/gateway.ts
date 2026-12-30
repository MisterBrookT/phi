// The Mac's model gateway (CLIProxyAPI on 127.0.0.1:8318, apps/gateway) in the phi page's Settings (brook 12-28). mackit runs it and
// keeps the choice on or off; phi calls its command, with fixed arguments, and has no switch of its own beside it. Until the gateway has moved
// there, mackit answers unknown_service (or is not installed) and svkit is asked the same way.
//   GET /api/gateway  {state, url, switch: {on, can, busy, why}, parts: [{name, state, reason}],
//   configured: {key, pi}, verified: {at, ready, models: {state, count}}};
//   404 when neither runs a gateway on this Mac. configured = what files say (pi: a provider in Pi's models.json points here; null = not
//   readable); verified = what answered at `at`. No model is called, so neither says that one works.
//   POST /api/gateway {on}  202, and the reads that follow say how it went: it may take two minutes. Off is refused while something uses the
//   gateway or nobody can tell (apps/gateway/in_use.py, asked by mackit); there is no way around that here.
// Behind the hub's sign-in like every route. Never in an answer: the client key, a login, an error text of the gateway.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { HubPlugin, HubRouteResult } from "../../core/hub-plugin.ts";
import { quiet, quietly } from "../../core/stale.ts";
import { matchPageRoute } from "../api/session-routes.ts";

/** Tests put a fake Mac here; no request and no setting can. */
export interface GatewayDeps { stateFile?: string; keyFile?: string; modelsFile?: string; origin?: string; waitMs?: number; freshMs?: number; svkit?: string[]; mackit?: string[] }

export const gatewayRelayAllowed = (path: string, method: string) => !!(matchPageRoute("getGateway", method, path) || matchPageRoute("postGateway", method, path));

const ORIGIN = "http://127.0.0.1:8318", SERVICE = "cliproxy";
/** Loopback answers in milliseconds; this is for a gateway that hangs. */
const ANSWER_MS = 3_000;
/** Several open pages share one look. */
const FRESH_MS = 1_000;
/** svkit writes its state every second; older than this, it is not running and what it says is old. */
const HEARTBEAT_S = 30;

/** The two commands and how long they may take. */
const MACKIT = [join(homedir(), ".local/bin/mackit")], SVKIT = [join(homedir(), ".local/bin/svkit")];
const STATUS_MS = 15_000, TURN_MS = 130_000;
/** Why a try was refused is shown this long; after that it may no longer be so. */
const REFUSED_MS = 120_000;
interface Said { version?: number; wanted?: string; state?: string; canSwitch?: boolean; reason?: string | null; error?: { code?: string; message?: string } | null; parts?: { name?: unknown; state?: unknown; reason?: unknown }[] }
/** What svkit printed, whatever its exit code; undefined for an svkit without on and off, or none. */
const ask = ([cmd, ...args]: string[], what: "on" | "off" | "status", timeout: number) => new Promise<Said | undefined>(done => {
	execFile(cmd, [...args, what, SERVICE, "--json"], { timeout }, quietly((_e, out) => { try { const d = JSON.parse(String(out)) as Said | null; done(d?.version === 1 ? d : undefined); } catch { done(undefined); } }));
});
const words = (text: unknown) => typeof text === "string" && text ? text.slice(0, 200) : null;

interface Service { pid?: number | null }
interface Supervisor { heartbeat?: number; services?: Record<string, Service | undefined> }
const readJson = <T>(file: string): T | undefined => { try { return JSON.parse(readFileSync(file, "utf8")) as T; } catch { return undefined; } };

/** Does a provider in Pi's models.json point here? Only its address is looked at. A provider an extension adds is not in that file. */
function piPointsHere(file: string, origin: string): boolean | null {
	const providers = readJson<{ providers?: Record<string, { baseUrl?: unknown } | null> } | null>(file)?.providers;
	if (!providers) return null;
	const port = new URL(origin).port;
	return Object.values(providers).some(p => { try { const u = new URL(String(p?.baseUrl)); return u.port === port && ["127.0.0.1", "localhost"].includes(u.hostname); } catch { return false; } });
}
const hasKey = (file: string) => { try { return readFileSync(file, "utf8").trim() !== ""; } catch { return false; } };

/** The models the gateway lists. Listed only: no model is called, so it does not say that one works. */
async function listed(origin: string, keyFile: string, waitMs: number): Promise<{ state: "ok" | "error"; count: number | null }> {
	try {
		const r = await fetch(`${origin}/v1/models`, { headers: { authorization: `Bearer ${readFileSync(keyFile, "utf8").trim()}` }, redirect: "error", signal: AbortSignal.timeout(waitMs) });
		const { data } = await r.json() as { data?: unknown };
		if (r.ok && Array.isArray(data)) return { state: "ok", count: data.length };
	} catch { /* no key, no answer or not JSON: said as "error" */ }
	return { state: "error", count: null };
}

const stateOf = (ready: boolean, known: boolean, runs: boolean) => ready ? "on" : !known ? "unknown" : runs ? "degraded" : "off";

export const gatewayHub = (o: GatewayDeps = {}): HubPlugin => () => {
	const stateFile = o.stateFile ?? join(homedir(), ".local/state/svkit/state.json"), keyFile = o.keyFile ?? join(homedir(), ".cliproxy/client-key");
	const modelsFile = o.modelsFile ?? join(homedir(), ".pi/agent/models.json");
	const origin = o.origin ?? ORIGIN, waitMs = o.waitMs ?? ANSWER_MS, svkitCmd = o.svkit ?? SVKIT, mackitCmd = o.mackit ?? MACKIT;
	let last: { at: number; look: Promise<HubRouteResult> } | undefined;
	let turning: "on" | "off" | undefined, failed: { text: string | null; at: number } | undefined;

	/** Who runs the gateway. A mackit that is there but gives no answer is not taken for "not moved yet": svkit must not start a second one. */
	async function runner(): Promise<{ name: "mackit" | "svkit"; cmd: string[]; said: Said | undefined }> {
		if (existsSync(mackitCmd[0])) {
			const said = await ask(mackitCmd, "status", STATUS_MS);
			if (said?.error?.code !== "unknown_service") return { name: "mackit", cmd: mackitCmd, said };
		}
		return { name: "svkit", cmd: svkitCmd, said: await ask(svkitCmd, "status", STATUS_MS) };
	}
	function turn(to: "on" | "off"): void {
		turning = to; failed = last = undefined;
		void quiet(async () => {
			const by = await runner(), said = await ask(by.cmd, to, TURN_MS), why = words(said?.error?.message);
			failed = { text: !said ? `${by.name} gave no answer. Look again in a minute.` : why && said.error?.code === "busy" ? `Still on: ${why}.` : why, at: Date.now() };
			turning = last = undefined;
		});
	}
	/** Its runner's choice, or the one it is working on, and why it cannot be changed or was not. */
	function choice(name: string, said: Said | undefined, runs: boolean) {
		if (turning) return { on: turning === "on", can: false, busy: true, why: null };
		const refused = failed && Date.now() - failed.at < REFUSED_MS ? failed.text : null;
		return { on: said?.wanted ? said.wanted === "on" : runs, can: said?.canSwitch === true, busy: false,
			why: refused ?? (said ? words(said.reason) : name === "svkit" ? "The svkit on this Mac cannot turn it on or off yet." : "mackit gives no answer.") };
	}

	/** Is its word current, and does the gateway run? mackit says "unknown" itself; svkit's state file is only believed while it is being written. */
	function seen({ name, said }: { name: string; said: Said | undefined }) {
		if (name === "mackit") return { name, said, known: !!said && said.state !== "unknown", runs: !!said && said.state !== "off", none: false };
		const svkit = readJson<Supervisor>(stateFile), own = svkit?.services?.[SERVICE];
		return { name, said, known: Date.now() / 1000 - (svkit?.heartbeat ?? 0) < HEARTBEAT_S, runs: !!own?.pid, none: !own };
	}

	const look = async (): Promise<HubRouteResult> => {
		const { name, said, known, runs, none } = seen(await runner());
		if (none) return { status: 404, body: { error: "No gateway runs on this Mac" } };
		const ready = await fetch(`${origin}/healthz`, { redirect: "error", signal: AbortSignal.timeout(waitMs) }).then(r => r.ok, () => false);
		return { status: 200, body: {
			state: said?.state === "starting" || said?.state === "stopping" ? said.state : stateOf(ready, known, runs), url: `${origin}/v1`,
			switch: choice(name, said, runs || ready),
			parts: (said?.parts ?? []).map(p => ({ name: words(p.name), state: words(p.state), reason: words(p.reason) })),
			configured: { key: hasKey(keyFile), pi: piPointsHere(modelsFile, origin) },
			verified: { at: Date.now(), ready, models: ready ? await listed(origin, keyFile, waitMs) : { state: "unknown", count: null } },
		} };
	};
	return {
		route(method, path, body) {
			if (matchPageRoute("postGateway", method, path)) return (async () => {
				const { on } = (await body() ?? {}) as { on?: unknown };
				if (typeof on !== "boolean") return { status: 400, body: { error: "on must be true or false" } };
				if (turning) return { status: 409, body: { error: `It is being turned ${turning} already` } };
				turn(on ? "on" : "off");
				return { status: 202, body: {} };
			})();
			if (!matchPageRoute("getGateway", method, path)) return undefined;
			if (!last || Date.now() - last.at > (o.freshMs ?? FRESH_MS)) last = { at: Date.now(), look: look() };
			return last.look;
		},
	};
};
