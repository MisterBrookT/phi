// The hub's outbound network env comes from mls net, never a hard-coded proxy (brook 12-19: every pi died at 19:23 and
// 01:40-02:02 when the proxy dropped; svkit started the hub with a proxy port that was no longer the proxy).
// `sh net.sh env` prints `export K=V ...` / `unset K ...` lines (mls re-probes in the background); the hub applies them to its
// own env, rereads them every few minutes and when the proxy stops answering, and hands them to every session it starts
// (tmux -e, since the tmux server's env goes stale). A watch pushes brook once when the proxy is down and once when it is back.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { open } from "node:fs/promises";
import { isRetryableAssistantError } from "@earendil-works/pi-ai";
import type { HubContext } from "../../core/hub-plugin.ts";
import { sessionFileById } from "../mac/remote-mac.ts";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { quiet, quietly } from "../../core/stale.ts"; import { singleInterval } from "../../core/single-timer.ts";
import { bypassProxyForLoopback } from "../session/remote-loopback.ts";

export interface NetEnv { set: Record<string, string>; unset: string[] }

/** The `export K=V K2=V2` and `unset K K2` lines of `net.sh env` (values never hold spaces there). */
export function parseNetEnv(text: string): NetEnv {
	const set: Record<string, string> = {}, unset: string[] = [];
	for (const line of text.split("\n")) {
		const [cmd, ...words] = line.trim().split(/\s+/);
		if (cmd === "export") for (const w of words) { const i = w.indexOf("="); if (i > 0) set[w.slice(0, i)] = w.slice(i + 1).replace(/^(['"])(.*)\1$/, "$2"); }
		else if (cmd === "unset") unset.push(...words.filter(w => /^\w+$/.test(w)));
	}
	return { set, unset };
}

/** mls net's script: ~/.mlschedule (after `mls migrate-state`), else ~/.mlkit. */
const netScript = (home = process.env.HOME || homedir()) => [join(home, ".mlschedule/net.sh"), join(home, ".mlkit/net.sh")].find(existsSync);

export interface NetEnvOptions { script?: string | false; env?: NodeJS.ProcessEnv; everyMs?: number; log?: (line: string) => void }

/** Apply mls net to `env` now and every `everyMs`; `sessionEnv()` is what a new session gets. Without the script the inherited
 *  env stays and one line is logged. */
export async function startNetEnv(o: NetEnvOptions = {}) {
	const env = o.env ?? process.env, log = o.log ?? (() => {});
	let current: NetEnv | undefined, missingLogged = false, running: Promise<void> | undefined;
	const run = (script: string) => new Promise<string>((ok, bad) => execFile("sh", [script, "env"], { timeout: 20_000, env: { ...env, MK_NET_DONE: "" } }, quietly((e, out) => e ? bad(e) : ok(String(out)))));
	const apply = (next: NetEnv) => {
		if (!Object.keys(next.set).length && !next.unset.length) throw new Error("no export lines");
		for (const k of next.unset) delete env[k];
		Object.assign(env, next.set);
		bypassProxyForLoopback(env);
		const now = next.set.HTTPS_PROXY ?? "";
		if (!current || (current.set.HTTPS_PROXY ?? "") !== now) log(`net: proxy ${now || "direct"} (mls net)`);
		current = next;
	};
	const script = () => { const f = o.script === false ? undefined : o.script ?? netScript(env.HOME); return f && existsSync(f) ? f : undefined; };
	const once = async () => {
		const f = script();
		if (!f) { if (!missingLogged) log("net: no mls net script; keeping the inherited proxy env"); missingLogged = true; return; }
		try { apply(parseNetEnv(await run(f))); } catch (e) { log(`net: ${f} env failed: ${(e as Error)?.message ?? e}`); }
	};
	const refresh = () => running ??= once().finally(() => { running = undefined; });
	await refresh();
	const t = singleInterval("net-refresh", () => void quiet(() => refresh()), o.everyMs ?? 180_000); t.unref?.();
	/** The proxy env a new session gets: what mls net set, and empty values for what it unset (tmux -e cannot unset). */
	const sessionEnv = (): Record<string, string> => {
		if (!current) return {};
		const out: Record<string, string> = {};
		for (const k of current.unset) out[k] = "";
		// The hub's own value wins (NO_PROXY gained loopback there).
		for (const [k, v] of Object.entries(current.set)) out[k] = env[k] ?? v;
		return out;
	};
	return { refresh, sessionEnv, stop: () => clearInterval(t) };
}

/** host:port of a proxy URL, or undefined for none / not a URL. */
function proxyAddress(url: string | undefined): { host: string; port: number } | undefined {
	if (!url) return undefined;
	try { const u = new URL(url); const port = Number(u.port) || (u.protocol === "https:" ? 443 : 80); return u.hostname ? { host: u.hostname.replace(/^\[|\]$/g, ""), port } : undefined; } catch { return undefined; }
}

const tcpOpen = (host: string, port: number, ms = 3_000) => new Promise<boolean>(ok => {
	const s = connect({ host, port }); const done = (v: boolean) => { s.destroy(); ok(v); };
	s.setTimeout(ms, quietly(() => done(false))); s.once("connect", quietly(() => done(true))); s.once("error", quietly(() => done(false)));
});

export interface ProxyWatchOptions {
	proxy: () => string | undefined;
	notify: (m: { title: string; body: string; session: string; tag: string }) => void;
	/** Called on each failed check (the hub rereads mls net then). */
	onFail?: () => void;
	/** Called once when the proxy answers again after a "down" push. */
	onBack?: () => void;
	everyMs?: number; failsBeforeAlert?: number; log?: (line: string) => void; now?: () => number;
}

/** Every 30 s: TCP connect to the proxy. After 2 failures in a row one "Proxy down" push, one "Proxy back" when it answers again. */
export function startProxyWatch(o: ProxyWatchOptions) {
	const log = o.log ?? (() => {}), now = o.now ?? Date.now, need = o.failsBeforeAlert ?? 2;
	let fails = 0, since = 0, down = false, checks = 0, busy = false;
	const at = (ms: number) => new Date(ms).toTimeString().slice(0, 5);
	const check = async () => {
		if (busy) return; busy = true;
		try {
			const url = o.proxy(), addr = proxyAddress(url);
			if (!addr) { fails = 0; return; }
			const where = `${addr.host}:${addr.port}`;
			if (await tcpOpen(addr.host, addr.port)) {
				if (down) { down = false; log(`net: proxy ${where} back`); o.notify({ title: "Proxy back", body: `${where} answers again (down since ${at(since)})`, session: "", tag: "phi-proxy" }); o.onBack?.(); }
				fails = 0;
			} else {
				if (fails++ === 0) since = now();
				o.onFail?.();
				if (fails >= need && !down) { down = true; log(`net: proxy ${where} down since ${at(since)}`); o.notify({ title: "Proxy down", body: `${where} not answering since ${at(since)}; sessions cannot reach the models`, session: "", tag: "phi-proxy" }); }
			}
		} finally { checks++; busy = false; }
	};
	const t = singleInterval("net-check", () => void quiet(() => check()), o.everyMs ?? 30_000); t.unref?.();
	return { stop: () => clearInterval(t), get checks() { return checks; } };
}

/** The last message entry of a Pi session file (read from its tail; the file can be large). */
type LastMessage = { role?: string; stopReason?: string; errorMessage?: string };
async function lastMessage(file: string): Promise<LastMessage | undefined> {
	const f = await open(file, "r");
	try {
		const { size } = await f.stat(), n = Math.min(size, 512 * 1024), buf = Buffer.alloc(n);
		await f.read(buf, 0, n, size - n);
		const lines = buf.toString("utf8").split("\n");
		for (let i = lines.length - 1; i >= 0; i--) { try { const e = JSON.parse(lines[i]); if (e?.type === "message") return e.message as LastMessage; } catch { /* a cut first line */ } }
	} finally { await f.close(); }
	return undefined;
}

/** True when a session's last turn ended on a network error after Pi's retries ran out, with nothing from the user since. */
async function stoppedOnNetwork(file: string): Promise<boolean> {
	const m = await lastMessage(file);
	return m?.role === "assistant" && m.stopReason === "error" && (isRetryableAssistantError(m as Parameters<typeof isRetryableAssistantError>[0]) || /fetch failed/i.test(String(m.errorMessage ?? "")));
}

/** Queue one "continue" for a settled session whose last turn died on the network. -> queued. */
async function continueOne(ctx: Pick<HubContext, "queue">, id: string, sessionsDir: string | undefined, log: (l: string) => void): Promise<boolean> {
	try {
		const file = await sessionFileById(id, sessionsDir);
		return !!file && await stoppedOnNetwork(file) && !!ctx.queue(id, "continue");
	} catch (e) { log(`net: continue ${id}: ${(e as Error)?.message ?? e}`); return false; }
}

/** brook 12-19: once the proxy is back, every live session whose last turn died on the network gets one "continue". A session
 *  still busy then (its last retry is ending) is looked at again until it settles, for `waitMs`. The caller runs this once per
 *  outage (on the "back" edge) and each session is settled once, so it gets at most one per outage. */
export async function continueStopped(ctx: Pick<HubContext, "liveSessions" | "queue">, sessionsDir?: string, log: (l: string) => void = () => {}, { waitMs = 120_000, everyMs = 500 } = {}): Promise<string[]> {
	const sent: string[] = [], open = new Set(ctx.liveSessions().map(s => s.id)), end = Date.now() + waitMs;
	for (;;) {
		const now: string[] = [], live = ctx.liveSessions().filter(s => open.has(s.id));
		for (const s of live.filter(s => !s.busy)) {
			open.delete(s.id);
			if (await continueOne(ctx, s.id, sessionsDir, log)) now.push(s.id);
		}
		if (now.length) log(`net: proxy back, continued ${now.length} session${now.length === 1 ? "" : "s"}: ${now.join(", ")}`);
		sent.push(...now);
		if (!live.some(s => s.busy) || Date.now() >= end) return sent;
		await new Promise<void>(r => { setTimeout(quietly(() => r()), everyMs).unref(); });
	}
}
