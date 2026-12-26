// Share links (brook 11-06): a teammate opens one read-only Mac page (Exp 112 on dashkit :3320) with a link that holds its own
// key, never the pairing key. Each share has a separate secret, so a separate relay room and AES key; the Mac keeps one agent
// socket per live share that answers only GET pin-proxy requests inside the share's scope. Everything else, including pi-rc's
// hello and other pins, gets no answer or 403. Shares expire (default 14 days) and can be revoked; both close the room at once.
import { quietly, quietlyVoid } from "../../../core/stale.ts";
import { singleInterval, singleTimeout } from "../../../core/single-timer.ts";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { userAgent } from "../../../core/phi-home.ts";
import { openRelayFrame, relayRoom, sealRelayFrame } from "./relay-agent.ts";
import { pinProxy } from "../../hub/pin-proxy.ts";

export type Share = { id: string; secret: string; port: number; paths: string[]; label: string; created: string; expires: string; revoked?: string };
const sharesPath = () => process.env.PHI_SHARES_PATH ?? join(userAgent(), "phi-remote", "shares.json");
const SHARE_DAYS = 14;

export function loadShares(path = sharesPath()): Share[] { try { const v = JSON.parse(readFileSync(path, "utf8")); return Array.isArray(v) ? v : []; } catch { return []; } }
function saveShares(list: Share[], path = sharesPath()) {
	mkdirSync(dirname(path), { recursive: true });
	const t = `${path}.${process.pid}.tmp`; writeFileSync(t, JSON.stringify(list, null, 1), { mode: 0o600 }); renameSync(t, path);
}
const shareLive = (s: Share, now = Date.now()) => !s.revoked && Date.parse(s.expires) > now;

/** paths: exact page paths, or a prefix ending in "*" for its data fetches ("/api/x112c*"). */
export function createShare(o: { port: number; paths: string[]; label: string; days?: number }, path = sharesPath(), now = Date.now()): Share {
	const s: Share = { id: randomBytes(4).toString("hex"), secret: randomBytes(32).toString("base64url"), port: o.port, paths: o.paths, label: o.label,
		created: new Date(now).toISOString(), expires: new Date(now + (o.days ?? SHARE_DAYS) * 86_400_000).toISOString() };
	saveShares([...loadShares(path), s], path);
	return s;
}
export function revokeShare(id: string, path = sharesPath(), now = Date.now()): boolean {
	const list = loadShares(path); const s = list.find(x => x.id === id && !x.revoked);
	if (!s) return false; s.revoked = new Date(now).toISOString(); saveShares(list, path); return true;
}
/** The first path is the page; the link opens it with the share's key in the fragment (#share=: never sent to a server, never stored as the pairing key). */
export const shareUrl = (origin: string, s: Share) => `${origin.replace(/\/$/, "")}/pin/${s.port}${s.paths[0]}#share=${s.secret}`;

/** Is this request inside the share? GET only, same port, path exact or under a "*" prefix; no "..". */
export function inScope(s: Share, q: { port?: unknown; path?: unknown; method?: unknown }): boolean {
	if (Number(q.port) !== s.port || String(q.method ?? "GET").toUpperCase() !== "GET") return false;
	const full = String(q.path ?? ""), p = full.split("?")[0];
	if (!p.startsWith("/") || p.includes("..") || p.includes("//") || /%2e|%2f/i.test(p)) return false;
	return s.paths.some(x => x.endsWith("*") ? p.startsWith(x.slice(0, -1)) : p === x);
}

/** Answer one decrypted frame from a share room. Exported for tests. */
export async function answerShare(s: Share, m: any, opts: { now?: number; fetcher?: typeof fetch } = {}): Promise<unknown | undefined> {
	if (m?.kind !== "request" || typeof m.id !== "string" || m.id.length > 100) return undefined;  // hello etc.: no sessions here
	const no = (status: number, error: string) => ({ kind: "response", id: m.id, status, error });
	if (!shareLive(s, opts.now)) return no(403, "This link has expired or was turned off.");
	if (m.path !== "/api/pin-proxy" || m.method !== "POST" || typeof m.body !== "string") return no(403, "Not shared.");
	let q: any; try { q = JSON.parse(m.body); } catch { return no(400, "bad request"); }
	if (!inScope(s, q)) return no(403, "This link only opens the shared page.");
	const r = await pinProxy({ port: s.port, path: String(q.path), method: "GET" }, { ports: () => new Set([s.port]), fetcher: opts.fetcher });
	return { kind: "response", id: m.id, status: r.status, body: r.body, error: r.status >= 300 ? (r.body as { error?: string }).error : undefined };
}

/** One agent socket per live share; re-reads shares.json every `everyMs`, so create, revoke and expiry apply within a minute. */
export function startShareAgents(o: { origin: string; socket?: (url: string) => WebSocket; everyMs?: number; log?: (s: string) => void; path?: string; fetcher?: typeof fetch }) {
	const open = new Map<string, { ws?: WebSocket; retry?: ReturnType<typeof setTimeout>; stop: boolean }>();
	const make = o.socket ?? (url => new WebSocket(url));
	const connect = (s: Share) => {
		const st = open.get(s.id); if (!st || st.stop) return;
		const ws = st.ws = make(`${o.origin.replace(/^http/, "ws").replace(/\/$/, "")}/socket/${relayRoom(s.secret)}/agent`);
		const beat = singleInterval(`share-beat:${s.id}`, quietly(() => { try { ws.send("ping"); } catch {} }), 15_000);
		ws.addEventListener("message", quietlyVoid(async (e: MessageEvent) => {
			const d = String(e.data); if (d === "pong") return;
			try { if (JSON.parse(d).signal) return; } catch { return; }
			let m: any; try { m = openRelayFrame(s.secret, d); } catch { return; }  // never act on frames we cannot open
			const cur = loadShares(o.path).find(x => x.id === s.id) ?? { ...s, revoked: "gone" };
			const reply = await answerShare(cur, m, { fetcher: o.fetcher }).catch(() => undefined);
			if (reply && ws.readyState === 1) ws.send(sealRelayFrame(s.secret, reply));
		}));
		ws.addEventListener("close", () => { clearInterval(beat); const x = open.get(s.id); if (x && !x.stop && x.ws === ws) x.retry = singleTimeout(`share-retry:${s.id}`, quietly(() => connect(s)), 5_000); });
		ws.addEventListener("error", () => { try { ws.close(); } catch {} });
	};
	const sync = () => {
		const live = new Map(loadShares(o.path).filter(s => shareLive(s)).map(s => [s.id, s]));
		for (const [id, st] of open) if (!live.has(id)) { st.stop = true; clearTimeout(st.retry); try { st.ws?.close(); } catch {} open.delete(id); o.log?.(`share ${id}: closed`); }
		for (const [id, s] of live) if (!open.has(id)) { open.set(id, { stop: false }); connect(s); o.log?.(`share ${id}: open (${s.label})`); }
	};
	sync();
	const timer = singleInterval(`shares:${o.origin}`, quietly(sync), o.everyMs ?? 30_000);
	return { sync, stop: () => { clearInterval(timer); for (const st of open.values()) { st.stop = true; clearTimeout(st.retry); try { st.ws?.close(); } catch {} } open.clear(); } };
}

// CLI: node plugins/remote/transports/cloudflare/share-links.ts create <port> <label> <path> [more paths…] [--days N] | list | revoke <id>
if (import.meta.url === `file://${process.argv[1]}`) {
	const [cmd, ...a] = process.argv.slice(2);
	const origin = (await import("./origin.ts")).cloudflareOrigin();
	if (!origin) { console.log("no remote.cloudflare.origin in ~/.phi/config.json"); process.exit(1); }
	if (cmd === "create") {
		const di = a.indexOf("--days"), days = di >= 0 ? Number(a.splice(di, 2)[1]) : undefined;
		const [port, label, ...paths] = a; const s = createShare({ port: Number(port), label, paths, days });
		console.log(`${s.id}  expires ${s.expires.slice(0, 10)}\n${shareUrl(origin, s)}`);
	} else if (cmd === "revoke") console.log(revokeShare(a[0]) ? `revoked ${a[0]}` : `no live share ${a[0]}`);
	else for (const s of loadShares()) console.log(`${s.id}  ${s.label}  :${s.port} ${s.paths.join(" ")}  ${s.revoked ? "revoked" : shareLive(s) ? `until ${s.expires.slice(0, 10)}` : "expired"}`);
	if (!existsSync(sharesPath()) && cmd !== "create") console.log("(no shares)");
}
